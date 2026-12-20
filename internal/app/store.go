package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"html/template"
	"io/fs"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "github.com/mattn/go-sqlite3"
	"github.com/ranitzky/subora/internal/billing"
	"github.com/ranitzky/subora/migrations"
)

type Config struct {
	Language, Zone, Currency, Theme, Accent       string
	Categories, Methods                           []string
	Due, Trials, Clock                            string
	Ntfy, NtfyToken, Webhook, PushUser, PushToken string
	Feed                                          string
	Amounts, Updates, AutoRates                   bool
	Rates, Manual                                 billing.Rates
	RateDate, Latest                              string
	Retention                                     int
}

func defaults(lang string) Config {
	c := Config{
		Language: lang, Currency: "EUR", Zone: "Europe/Berlin",
		Theme: "system", Accent: "mint",
		Due: "3", Trials: "3", Clock: "09:00", Retention: 7,
		Categories: []string{"Streaming", "Music", "Software", "Cloud", "Gaming", "News", "Other"},
		Methods:    []string{"PayPal", "Credit card", "Direct debit", "Apple App Store", "Google Play", "Prepaid"},
		Rates:      billing.Rates{"EUR": 1e8}, Manual: billing.Rates{},
	}
	if lang == "de" {
		c.Categories = []string{"Streaming", "Musik", "Software", "Cloud", "Gaming", "Nachrichten", "Sonstiges"}
		c.Methods[1] = "Kreditkarte"
		c.Methods[2] = "Lastschrift"
	}
	return c
}

func (c Config) now(now time.Time) time.Time {
	loc, err := time.LoadLocation(c.Zone)
	if err != nil {
		return now.UTC()
	}
	return now.In(loc)
}

func (c Config) rates() billing.Rates {
	r := billing.Rates{}
	for k, v := range c.Rates {
		r[k] = v
	}
	for k, v := range c.Manual {
		r[k] = v
	}
	r["EUR"] = 1e8
	return r
}

type App struct {
	db           *sql.DB
	dir, backups string
	proxies      []netip.Prefix
	views        map[string]*template.Template
	mu           sync.RWMutex
	// Acquire before mu so a restore never interleaves with a job from the old database.
	jobsMu   sync.Mutex
	attempts map[string]attempt
	now      func() time.Time
}

func Open(dir, backups, proxies string) (*App, error) {
	if backups == "" {
		backups = filepath.Join(dir, "backups")
	}
	for _, p := range []string{dir, backups, filepath.Join(dir, "icons")} {
		if err := os.MkdirAll(p, 0700); err != nil {
			return nil, err
		}
	}
	a := &App{dir: dir, backups: backups, attempts: map[string]attempt{}, now: time.Now}
	for _, cidr := range strings.FieldsFunc(proxies, func(c rune) bool { return c == ',' || c == ' ' }) {
		p, err := netip.ParsePrefix(cidr)
		if err != nil {
			return nil, err
		}
		a.proxies = append(a.proxies, p)
	}
	path, err := filepath.Abs(filepath.Join(dir, "subora.db"))
	if err != nil {
		return nil, err
	}
	uri := url.URL{Scheme: "file", Path: path}
	a.db, err = sql.Open("sqlite3", uri.String()+"?_journal_mode=WAL&_busy_timeout=5000&_foreign_keys=on&_secure_delete=on")
	if err != nil {
		return nil, err
	}
	a.db.SetMaxOpenConns(4)
	if err = a.migrate(); err == nil {
		err = os.Chmod(path, 0600)
	}
	if err == nil {
		a.views, err = templates()
	}
	if err != nil {
		a.Close()
		return nil, err
	}
	return a, nil
}

func (a *App) Close() error { return a.db.Close() }
func (a *App) migrate() error {
	var version int
	if err := a.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	files, err := fs.Glob(migrations.Files, "*.sql")
	if err != nil {
		return err
	}
	if version < 0 || version > len(files) {
		return fmt.Errorf("unsupported database schema %d", version)
	}
	if version > 0 && version < len(files) {
		if err := a.saveBackup("migration"); err != nil && err != sql.ErrNoRows {
			return fmt.Errorf("backup before migration: %w", err)
		}
	}
	for i, path := range files[version:] {
		sqlText, err := migrations.Files.ReadFile(path)
		if err != nil {
			return err
		}
		if err = transaction(a.db, func(tx *sql.Tx) error {
			_, e := tx.Exec(string(sqlText) + fmt.Sprintf("\nPRAGMA user_version=%d", version+i+1))
			return e
		}); err != nil {
			return err
		}
	}
	return nil
}

func transaction(db *sql.DB, fn func(*sql.Tx) error) error {
	tx, err := db.BeginTx(context.Background(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

type queryer interface {
	Query(string, ...any) (*sql.Rows, error)
	QueryRow(string, ...any) *sql.Row
}

type executor interface {
	Exec(string, ...any) (sql.Result, error)
}

func settings(db queryer) (c Config, password string, err error) {
	var body string
	err = db.QueryRow("SELECT body,password FROM settings WHERE id=1").Scan(&body, &password)
	if err == nil {
		err = json.Unmarshal([]byte(body), &c)
	}
	return
}

func saveConfig(db executor, c Config) error {
	body, err := json.Marshal(c)
	if err != nil {
		return err
	}
	_, err = db.Exec("UPDATE settings SET body=? WHERE id=1", string(body))
	return err
}

func loadSubscriptions(db queryer) ([]billing.Subscription, error) {
	rows, err := db.Query("SELECT body FROM subscriptions ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var subs []billing.Subscription
	for rows.Next() {
		var s billing.Subscription
		var raw []byte
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &s); err != nil {
			return nil, err
		}
		subs = append(subs, s)
	}
	return subs, rows.Err()
}

func getSub(db queryer, id string) (s billing.Subscription, err error) {
	var raw []byte
	if err = db.QueryRow("SELECT body FROM subscriptions WHERE id=?", id).Scan(&raw); err == nil {
		err = json.Unmarshal(raw, &s)
	}
	return
}

func saveSub(db executor, s billing.Subscription) error {
	if !s.Valid() {
		return errInput
	}
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	_, err = db.Exec("INSERT INTO subscriptions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body", s.ID, string(body))
	return err
}
