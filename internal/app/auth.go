package app

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
)

type attempt struct {
	count int
	until time.Time
}

type device struct {
	Hash, Name string
	Current    bool
}

func token() string               { var b [32]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func digest(raw string) string    { b := sha256.Sum256([]byte(raw)); return hex.EncodeToString(b[:]) }
func validPassword(s string) bool { return len(s) >= 12 && len(s) <= 512 }

func passwordHash(password, salt string) string {
	return salt + ":" + hex.EncodeToString(argon2.IDKey([]byte(password), []byte(salt), 3, 32*1024, 1, 32))
}

func matches(hash, password string) bool {
	salt, _, ok := strings.Cut(hash, ":")
	return ok && len(password) <= 512 && subtle.ConstantTimeCompare([]byte(hash), []byte(passwordHash(password, salt))) == 1
}

func (a *App) Reset(password string) error {
	if !validPassword(password) {
		return errInput
	}
	return a.setPassword(passwordHash(password, token()))
}

func (a *App) setPassword(hash string) error {
	return transaction(a.db, func(tx *sql.Tx) error {
		res, err := tx.Exec("UPDATE settings SET password=? WHERE id=1", hash)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil || n != 1 {
			return errors.New("setup required")
		}
		_, err = tx.Exec("DELETE FROM sessions")
		return err
	})
}

func (a *App) trusted(addr string) bool {
	ip, err := netip.ParseAddr(addr)
	if err != nil {
		return false
	}
	for _, network := range a.proxies {
		if network.Contains(ip.Unmap()) {
			return true
		}
	}
	return false
}

func (a *App) client(r *http.Request) (string, bool) {
	addr, _, _ := net.SplitHostPort(r.RemoteAddr)
	secure := r.TLS != nil
	if a.trusted(addr) {
		secure = secure || r.Header.Get("X-Forwarded-Proto") == "https"
		hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
		for i := len(hops) - 1; i >= 0 && a.trusted(addr); i-- {
			ip, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
			if err != nil || ip.Zone() != "" {
				break
			}
			addr = ip.Unmap().String()
		}
	}
	return addr, secure
}

func (a *App) cookie(w http.ResponseWriter, r *http.Request, name, value string, ttl int) {
	_, secure := a.client(r)
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: secure, MaxAge: ttl})
}

func cookie(r *http.Request, key string) string {
	c, err := r.Cookie(key)
	if err != nil {
		return ""
	}
	return c.Value
}

func (a *App) loggedIn(r *http.Request) bool {
	var yes int
	err := a.db.QueryRow("SELECT 1 FROM sessions WHERE hash=? AND expires>?", digest(cookie(r, "session")), a.now().Unix()).Scan(&yes)
	return err == nil
}

func (a *App) devices(r *http.Request) ([]device, error) {
	rows, err := a.db.Query("SELECT hash,device FROM sessions WHERE expires>?", a.now().Unix())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []device
	for rows.Next() {
		var d device
		if err = rows.Scan(&d.Hash, &d.Name); err != nil {
			return nil, err
		}
		d.Current = d.Hash == digest(cookie(r, "session"))
		list = append(list, d)
	}
	return list, rows.Err()
}

func (a *App) login(w http.ResponseWriter, r *http.Request) error {
	key := token()
	duration := 12 * time.Hour
	ttl := 0
	if r.PostFormValue("remember") == "1" {
		duration = 30 * 24 * time.Hour
		ttl = int(duration.Seconds())
	}
	_, err := a.db.Exec("INSERT INTO sessions VALUES(?,?,?)", digest(key), r.UserAgent()[:min(180, len(r.UserAgent()))], a.now().Add(duration).Unix())
	if err == nil {
		a.cookie(w, r, "session", key, ttl)
	}
	return err
}

var errLogin = errors.New("access denied")
var errSlow = errors.New("too many attempts")

func (a *App) checkPassword(r *http.Request, hash string) error {
	ip, _ := a.client(r)
	now := a.now()
	for k, at := range a.attempts {
		if !at.until.After(now) {
			delete(a.attempts, k)
		}
	}
	at := a.attempts[ip]
	if at.count >= 6 {
		return errSlow
	}
	if !matches(hash, r.PostFormValue("password")) {
		if at.count == 0 {
			// Limit memory without locking out unrelated addresses.
			if len(a.attempts) >= 512 {
				var oldest string
				for key, candidate := range a.attempts {
					if oldest == "" || candidate.until.Before(a.attempts[oldest].until) {
						oldest = key
					}
				}
				delete(a.attempts, oldest)
			}
			at.until = now.Add(10 * time.Minute)
		}
		at.count++
		a.attempts[ip] = at
		return errLogin
	}
	delete(a.attempts, ip)
	return nil
}

func (a *App) security(w http.ResponseWriter, r *http.Request, hash string) error {
	switch r.URL.Path {
	case "/setup":
		c := defaults(r.PostFormValue("language"))
		readGeneral(r, &c)
		if theme := r.PostFormValue("theme"); theme != "" {
			c.Theme = theme
		}
		if !c.valid() {
			return errInput
		}
		if r.PostFormValue("mode") == "password" {
			p := r.PostFormValue("password")
			if !validPassword(p) {
				return errInput
			}
			hash = passwordHash(p, token())
		} else if r.PostFormValue("mode") != "open" {
			return errInput
		}
		raw, _ := json.Marshal(c)
		if _, err := a.db.Exec("INSERT INTO settings (id,body,password) VALUES(1,?,?)", string(raw), hash); err != nil {
			return err
		}
		if hash != "" {
			return a.login(w, r)
		}
	case "/login":
		if err := a.checkPassword(r, hash); err != nil {
			return err
		}
		return a.login(w, r)
	case "/password":
		if hash != "" {
			if err := a.checkPassword(r, hash); err != nil {
				return err
			}
		}
		if r.PostFormValue("disable") == "1" && hash != "" {
			return a.setPassword("")
		}
		if err := a.Reset(r.PostFormValue("new")); err != nil {
			return err
		}
		return a.login(w, r)
	case "/revoke", "/logout":
		key := digest(cookie(r, "session"))
		if r.URL.Path == "/revoke" {
			key = r.PostFormValue("hash")
		}
		if key == digest(cookie(r, "session")) {
			a.cookie(w, r, "session", "", -1)
		}
		_, err := a.db.Exec("DELETE FROM sessions WHERE hash=?", key)
		return err
	default:
		return errInput
	}
	return nil
}
