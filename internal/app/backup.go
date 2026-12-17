package app

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mattn/go-sqlite3"
	"github.com/ranitzky/subora/internal/billing"
	"golang.org/x/crypto/argon2"
)

type delivery struct {
	Event, Day string
	Dismissed  bool
}

type archive struct {
	Version       int
	Settings      Config
	Subscriptions []billing.Subscription
	Icons         map[string][]byte
	Deliveries    []delivery
}

func snapshot(db *sql.DB) (*sql.DB, error) {
	mem, err := sql.Open("sqlite3", ":memory:")
	if err != nil {
		return nil, err
	}
	mem.SetMaxOpenConns(1)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	src, err := db.Conn(ctx)
	if err != nil {
		mem.Close()
		return nil, err
	}
	defer src.Close()
	dst, err := mem.Conn(ctx)
	if err != nil {
		mem.Close()
		return nil, err
	}
	err = src.Raw(func(s any) error {
		return dst.Raw(func(d any) error {
			backup, e := d.(*sqlite3.SQLiteConn).Backup("main", s.(*sqlite3.SQLiteConn), "main")
			if e != nil {
				return e
			}
			for {
				done, e := backup.Step(256)
				if e != nil || ctx.Err() != nil {
					backup.Finish()
					return errors.Join(e, ctx.Err())
				}
				if done {
					return backup.Finish()
				}
			}
		})
	})
	dst.Close()
	if err != nil {
		mem.Close()
		return nil, err
	}
	return mem, nil
}

func (a *App) archive(pass string) ([]byte, error) {
	if pass == "" {
		return a.archiveWithKey(nil)
	}
	key, err := newBackupKey(pass)
	if err != nil {
		return nil, err
	}
	return a.archiveWithKey(key)
}

func (a *App) archiveWithKey(key *backupKey) ([]byte, error) {
	db, err := snapshot(a.db)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	data := archive{Version: 1, Icons: map[string][]byte{}}
	c, _, err := settings(db)
	if err != nil {
		return nil, err
	}
	if key == nil {
		c.Ntfy = ""
		c.NtfyToken = ""
		c.PushUser = ""
		c.PushToken = ""
		c.Webhook = ""
		c.Feed = ""
	}
	data.Settings = c
	if data.Subscriptions, err = loadSubscriptions(db); err != nil {
		return nil, err
	}
	for _, s := range data.Subscriptions {
		if s.Icon != "" {
			raw, err := os.ReadFile(a.iconPath(s.Icon))
			if err != nil {
				return nil, err
			}
			data.Icons[s.Icon] = raw
		}
	}
	rows, err := db.Query("SELECT event,day,dismissed FROM deliveries")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var d delivery
		if err = rows.Scan(&d.Event, &d.Day, &d.Dismissed); err != nil {
			return nil, err
		}
		data.Deliveries = append(data.Deliveries, d)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	zip := gzip.NewWriter(&buf)
	limited := &limitedWriter{w: zip, left: 128 << 20}
	if err = json.NewEncoder(limited).Encode(data); err != nil {
		return nil, err
	}
	if err = zip.Close(); err != nil {
		return nil, err
	}
	if buf.Len() > 60<<20 {
		return nil, errors.New("backup too large")
	}
	if key == nil {
		return buf.Bytes(), nil
	}
	box := backupCipher(key[16:])
	return box.Seal(append([]byte("SUB1"), key[:16]...), nil, buf.Bytes(), nil), nil
}

type limitedWriter struct {
	w    io.Writer
	left int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	l.left -= len(p)
	if l.left < 0 {
		return 0, errors.New("archive too large")
	}
	return l.w.Write(p)
}

// Scheduled backups keep the salt and derived key locally. Each encryption
// uses a fresh random GCM nonce. Only the salt is included in the header.
type backupKey [16 + 32]byte

func deriveKey(pass string, salt []byte) []byte {
	return argon2.IDKey([]byte(pass), salt, 3, 32*1024, 1, 32)
}

func newBackupKey(pass string) (*backupKey, error) {
	if !validPassword(pass) {
		return nil, errInput
	}
	var key backupKey
	rand.Read(key[:16])
	copy(key[16:], deriveKey(pass, key[:16]))
	return &key, nil
}

func backupCipher(key []byte) cipher.AEAD {
	block, _ := aes.NewCipher(key)
	box, _ := cipher.NewGCMWithRandomNonce(block)
	return box
}

func unpack(raw []byte, pass string) (data archive, err error) {
	encrypted := bytes.HasPrefix(raw, []byte("SUB1"))
	if encrypted {
		if len(raw) < 48 || !validPassword(pass) {
			return data, errInput
		}
		raw, err = backupCipher(deriveKey(pass, raw[4:20])).Open(nil, nil, raw[20:], nil)
		if err != nil {
			return data, errInput
		}
	}
	zip, err := gzip.NewReader(bytes.NewReader(raw))
	if err != nil {
		return data, errInput
	}
	defer zip.Close()
	src, err := io.ReadAll(io.LimitReader(zip, (128<<20)+1))
	if err != nil || len(src) > 128<<20 || json.Unmarshal(src, &data) != nil || data.Version != 1 || !data.Settings.valid() {
		return data, errInput
	}
	if !encrypted {
		c := data.Settings
		if c.Feed+c.PushUser+c.PushToken+c.Webhook+c.Ntfy+c.NtfyToken != "" {
			return data, errInput
		}
	}
	return data, nil
}

func (a *App) restore(raw []byte, pass string) error {
	data, err := unpack(raw, pass)
	if err != nil {
		return err
	}
	var added []string
	defer func() {
		if err != nil {
			for _, path := range added {
				os.Remove(path)
			}
		}
	}()
	old, err := loadSubscriptions(a.db)
	if err != nil {
		return err
	}
	err = transaction(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec("DELETE FROM subscriptions; DELETE FROM sessions; DELETE FROM jobs; DELETE FROM deliveries"); e != nil {
			return e
		}
		seen := map[string]bool{}
		for _, s := range data.Subscriptions {
			if !s.Valid() || !safeID.MatchString(s.ID) || seen[s.ID] {
				return errInput
			}
			seen[s.ID] = true
			if s.Icon != "" {
				img, e := iconBytes(bytes.NewReader(data.Icons[s.Icon]))
				if e != nil {
					return e
				}
				s.Icon = token()
				path := a.iconPath(s.Icon)
				added = append(added, path)
				if e = os.WriteFile(path, img, 0600); e != nil {
					return e
				}
			}
			if e := saveSub(tx, s); e != nil {
				return e
			}
		}
		for _, d := range data.Deliveries {
			if _, e := tx.Exec("INSERT INTO deliveries VALUES(?,?,?)", d.Event, d.Day, d.Dismissed); e != nil {
				return e
			}
		}
		return saveConfig(tx, data.Settings)
	})
	if err == nil {
		for _, s := range old {
			if s.Icon != "" {
				os.Remove(a.iconPath(s.Icon))
			}
		}
	}
	return err
}

func (a *App) restoreForm(r *http.Request) error {
	f, _, err := r.FormFile("archive")
	if err != nil || field(r, "confirm") != "1" {
		return errInput
	}
	defer f.Close()
	raw, err := io.ReadAll(f)
	if err != nil {
		return errInput
	}
	return a.restore(raw, r.PostFormValue("pass"))
}

func (a *App) exportBackup(w http.ResponseWriter, r *http.Request) error {
	raw, err := a.archive(r.PostFormValue("pass"))
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename=subora-"+a.now().Format(time.DateOnly)+".subora")
	_, err = w.Write(raw)
	return err
}

func (a *App) keyPath() string { return filepath.Join(a.dir, ".backup-key") }

func (a *App) configureBackup(pass string, clear bool) error {
	if clear {
		err := os.Remove(a.keyPath())
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	if pass == "" {
		return nil
	}
	key, err := newBackupKey(pass)
	if err != nil {
		return err
	}
	return atomicWrite(a.keyPath(), key[:])
}

func atomicWrite(path string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".saving-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	err = errors.Join(err, f.Sync(), f.Close())
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

func (a *App) saveBackup(prefix string) error {
	var key *backupKey
	material, err := os.ReadFile(a.keyPath())
	if err == nil {
		if len(material) != len(backupKey{}) {
			return errors.New("invalid scheduled backup key")
		}
		key = (*backupKey)(material)
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	raw, err := a.archiveWithKey(key)
	if err != nil {
		return err
	}
	return atomicWrite(filepath.Join(a.backups, prefix+"-"+a.now().UTC().Format("2006-01-02T150405Z")+".subora"), raw)
}

func (a *App) prune(days int) error {
	files, err := os.ReadDir(a.backups)
	if err != nil {
		return err
	}
	for _, f := range files {
		name := f.Name()
		if !strings.HasPrefix(name, "daily-") || !strings.HasSuffix(name, ".subora") {
			continue
		}
		t, e := time.Parse("daily-2006-01-02T150405Z.subora", name)
		if e == nil && !t.After(a.now().AddDate(0, 0, -days)) {
			if err := os.Remove(filepath.Join(a.backups, name)); err != nil {
				return err
			}
		}
	}
	return nil
}
