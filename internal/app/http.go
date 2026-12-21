package app

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/ranitzky/subora/web"
)

var errInput = errors.New("invalid input")
var safeID = regexp.MustCompile(`^[0-9a-f]{64}$`)

func csrf(key, nonce string) string {
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(nonce))
	return hex.EncodeToString(m.Sum(nil))
}

func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	assets, _ := fs.Sub(web.Files, "static")
	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServerFS(assets)))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if a.db.PingContext(r.Context()) != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		fmt.Fprintln(w, "ok")
	})
	key := token()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		if r.Method != "GET" && r.Method != "POST" {
			http.Error(w, "405", 405)
			return
		}
		nonce := cookie(r, "csrf")
		if !safeID.MatchString(nonce) {
			nonce = token()
			a.cookie(w, r, "csrf", nonce, 0)
		}
		stamp := csrf(key, nonce)
		if r.Method == "POST" {
			// Check access before parsing potentially large files. The route
			// also checks the session after the upload, in case it was revoked.
			if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
				_, password, err := settings(a.db)
				if err != nil || password != "" && !a.loggedIn(r) {
					http.Error(w, "401", http.StatusUnauthorized)
					return
				}
			}
			limit := int64(2 << 20)
			if r.URL.Path == "/restore" {
				limit = 64 << 20
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
				if err := r.ParseMultipartForm(2 << 20); err != nil {
					http.Error(w, "413", 413)
					return
				}
				defer r.MultipartForm.RemoveAll()
			} else if err := r.ParseForm(); err != nil {
				http.Error(w, "400", 400)
				return
			}
			if !hmac.Equal([]byte(stamp), []byte(r.PostFormValue("csrf"))) {
				http.Error(w, "403", 403)
				return
			}
		}
		if r.Method == "POST" && r.URL.Path == "/restore" {
			a.jobsMu.Lock()
			defer a.jobsMu.Unlock()
		}
		// Network tests and downloads never take the database write lock.
		switch {
		case r.URL.Path == "/test":
		case r.Method == "POST" && r.URL.Path != "/backup" && r.URL.Path != "/subscription/preview":
			a.mu.Lock()
			defer a.mu.Unlock()
		default:
			a.mu.RLock()
			defer a.mu.RUnlock()
		}
		if err := a.route(w, r, stamp); err != nil {
			code := http.StatusInternalServerError
			switch {
			case errors.Is(err, errInput):
				code = 400
			case errors.Is(err, errLogin):
				code = 401
			case errors.Is(err, errSlow):
				code = 429
			case errors.Is(err, sql.ErrNoRows):
				code = 404
			default:
				slog.Error("request failed", "kind", fmt.Sprintf("%T", err))
			}
			a.renderError(w, r, code)
		}
	})
	protected := http.NewCrossOriginProtection().Handler(mux)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data:; connect-src 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Form POSTs on LAN HTTP need a usable Origin when Fetch Metadata is absent.
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		protected.ServeHTTP(w, r)
	})
}

func redirect(w http.ResponseWriter, r *http.Request, target string) {
	u, err := url.ParseRequestURI(target)
	if err != nil || u.IsAbs() || u.Host != "" || !localPage(u.Path) {
		target = "/"
	}
	http.Redirect(w, r, target, 303)
}

func localPage(s string) bool {
	return s == "/" || s == "/subscriptions" || s == "/calendar" || s == "/stats"
}

func browserLanguage(r *http.Request) string {
	selected, best := "en", 0.0
	for preference := range strings.SplitSeq(strings.Join(r.Header.Values("Accept-Language"), ","), ",") {
		tag, weight, weighted := strings.Cut(preference, ";")
		lang, _, _ := strings.Cut(strings.ToLower(strings.TrimSpace(tag)), "-")
		if lang != "de" && lang != "en" {
			continue
		}
		quality := 1.0
		if weighted {
			key, value, ok := strings.Cut(weight, "=")
			if !ok || !strings.EqualFold(strings.TrimSpace(key), "q") {
				continue
			}
			var err error
			quality, err = strconv.ParseFloat(strings.TrimSpace(value), 64)
			if err != nil || quality > 1 {
				continue
			}
		}
		if quality > best {
			selected, best = lang, quality
		}
	}
	return selected
}

func (a *App) route(w http.ResponseWriter, r *http.Request, stamp string) error {
	path := r.URL.Path
	c, hash, err := settings(a.db)
	setup := errors.Is(err, sql.ErrNoRows)
	if err != nil && !setup {
		return err
	}
	if setup {
		q := r.URL.Query()
		lang := q.Get("language")
		if lang == "" {
			lang = q.Get("lang")
		}
		if lang != "en" && lang != "de" {
			lang = browserLanguage(r)
		}
		c = defaults(lang)
		switch theme := q.Get("theme"); theme {
		case "light", "dark", "system":
			c.Theme = theme
		}
	}
	if strings.HasPrefix(path, "/feed/") {
		if r.Method != "GET" || c.Feed == "" || !hmac.Equal([]byte(path), []byte("/feed/"+c.Feed+".ics")) {
			return sql.ErrNoRows
		}
		return a.calendarFeed(w, c)
	}
	locked := hash != "" && !a.loggedIn(r)
	if setup || locked {
		screen := "login"
		if setup {
			screen = "setup"
		}
		if r.Method == "GET" && localPage(path) {
			return a.screen(w, r, stamp, c, screen, hash != "")
		}
		if r.Method != "POST" || path != "/"+screen {
			return errLogin
		}
		if err = a.security(w, r, hash); err != nil {
			return err
		}
		redirect(w, r, "/")
		return nil
	}
	if r.Method == "GET" {
		switch {
		case path == "/export.csv" || path == "/sample.csv":
			return a.exportCSV(w, path == "/sample.csv")
		case strings.HasPrefix(path, "/icons/"):
			return a.serveIcon(w, r)
		case localPage(path):
			return a.screen(w, r, stamp, c, "app", hash != "")
		default:
			return sql.ErrNoRows
		}
	}
	target := r.PostFormValue("return")
	switch path {
	case "/setup", "/login":
		return errInput
	case "/password", "/logout", "/revoke":
		err = a.security(w, r, hash)
	case "/subscription/preview":
		return a.previewSchedule(w, r, c)
	case "/subscription":
		err = a.edit(r, &c)
	case "/settings":
		err = a.preferences(r, &c)
	case "/test":
		err = a.testChannel(r, c)
	case "/import":
		return a.importCSV(w, r, c, stamp, hash != "")
	case "/backup":
		return a.exportBackup(w, r)
	case "/restore":
		err = a.restoreForm(r)
	case "/dismiss":
		err = a.dismiss(r, c)
	default:
		return sql.ErrNoRows
	}
	if err != nil {
		return err
	}
	redirect(w, r, target)
	return nil
}
