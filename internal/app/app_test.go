package app

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/ranitzky/subora/internal/billing"
	"github.com/ranitzky/subora/web"
)

func testApp(t testing.TB, init bool) *App {
	t.Helper()
	a, err := Open(t.TempDir(), "", "127.0.0.1/32")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	a.now = func() time.Time { return time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC) }
	if init {
		raw, _ := json.Marshal(defaults("de"))
		if _, err = a.db.Exec("INSERT INTO settings (id,body) VALUES(1,?)", string(raw)); err != nil {
			t.Fatal(err)
		}
	}
	return a
}

func fixture(i int) billing.Subscription {
	return billing.Subscription{ID: token(), Name: fmt.Sprintf("Service %d", i), Currency: "EUR", Category: "Streaming", Anchor: billing.Day(fmt.Sprintf("2026-01-%02d", i%28+1)), Since: "2025-01-01", Created: "2025-01-01", Unit: "month", Every: 1, Prices: []billing.Price{{From: "2025-01-01", Cents: 1299}}}
}

func requestForm(h http.Handler, method, path string, params url.Values, cookies []*http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(params.Encode()))
	for _, c := range cookies {
		r.AddCookie(c)
	}
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestBrowserLanguage(t *testing.T) {
	for _, tc := range []struct{ header, want string }{
		{"de-CH,de;q=0.9,en;q=0.8", "de"},
		{"en-GB,en;q=0.9,de;q=0.8", "en"},
		{"fr-CA, de-AT;q=0.8, en;q=0.7", "de"},
		{"de;q=0.3,en;q=0.9", "en"},
		{" DE-DE , en", "de"},
		{"fr-FR,fr;q=0.9", "en"},
		{"de;q=0", "en"},
		{"den;q=1,de;q=invalid", "en"},
		{"", "en"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("Accept-Language", tc.header)
		if got := browserLanguage(r); got != tc.want {
			t.Errorf("Accept-Language %q: got %q, want %q", tc.header, got, tc.want)
		}
	}
}

func TestSetupRaceAndAccess(t *testing.T) {
	a := testApp(t, false)
	h := a.Handler()
	w := requestForm(h, "GET", "/?step=password&language=en&theme=dark", nil, nil)
	stamp := regexp.MustCompile(`name="csrf" value="([a-f0-9]+)"`).FindStringSubmatch(w.Body.String())
	if w.Code != 200 || len(stamp) != 2 {
		t.Fatal("setup password form with CSRF token is unavailable", w.Code)
	}
	cookies := w.Result().Cookies()
	form := url.Values{"mode": {"password"}, "language": {"en"}, "theme": {"dark"}, "zone": {"UTC"}, "currency": {"USD"}, "password": {"example password"}}
	if requestForm(h, "POST", "/setup", form, cookies).Code != 403 {
		t.Fatal("missing CSRF")
	}
	form.Set("csrf", stamp[1])
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i := range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); codes[i] = requestForm(h, "POST", "/setup", form, cookies).Code }()
	}
	wg.Wait()
	slices.Sort(codes)
	if codes[0] != 303 || codes[1] < 400 {
		t.Fatal(codes)
	}
	if c, _, err := settings(a.db); err != nil || c.Language != "en" || c.Theme != "dark" {
		t.Fatal("setup preferences were not saved", err)
	}
	if requestForm(h, "GET", "/export.csv", nil, nil).Code != 401 || requestForm(h, "POST", "/subscription", form, cookies).Code != 401 {
		t.Fatal("unprotected data")
	}
	form.Set("password", "wrong")
	for i := range 7 {
		code := requestForm(h, "POST", "/login", form, cookies).Code
		if i < 6 && code != 401 || i == 6 && code != 429 {
			t.Fatal(i, code)
		}
	}
	if err := a.Reset("new reset password"); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := a.db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&count); err != nil || count != 0 {
		t.Fatal(err, count)
	}
}

func TestBackupAndRollback(t *testing.T) {
	a := testApp(t, true)
	c, _, _ := settings(a.db)
	c.Feed = token()
	c.PushUser = "private"
	c.Webhook = "https://example.org/hook/secret"
	if err := saveConfig(a.db, c); err != nil {
		t.Fatal(err)
	}
	s := fixture(1)
	s.Icon = token()
	icon, _ := web.Files.ReadFile("static/icon-192.png")
	if e := os.WriteFile(a.iconPath(s.Icon), icon, 0600); e != nil {
		t.Fatal(e)
	}
	if e := saveSub(a.db, s); e != nil {
		t.Fatal(e)
	}
	clear, err := a.archive("")
	if err != nil {
		t.Fatal(err)
	}
	data, err := unpack(clear, "")
	if err != nil || data.Settings.Feed+data.Settings.PushUser+data.Settings.Webhook != "" {
		t.Fatal(err)
	}
	pass := "test backup password"
	raw, err := a.archive(pass)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("private")) {
		t.Fatal("leaked credential")
	}
	a.db.Exec("DELETE FROM subscriptions; INSERT INTO sessions VALUES('hash','test',1)")
	if err = a.restore(raw, "bad password!"); err == nil {
		t.Fatal("wrong password accepted")
	}
	if list, _ := loadSubscriptions(a.db); len(list) != 0 {
		t.Fatal("partial restore")
	}
	if err = a.restore(raw, pass); err != nil {
		t.Fatal(err)
	}
	restored, err := getSub(a.db, s.ID)
	if err != nil || restored.Name != s.Name || restored.Icon == s.Icon {
		t.Fatal(err, restored)
	}
	if _, err = os.Stat(a.iconPath(restored.Icon)); err != nil {
		t.Fatal(err)
	}
	c, _, _ = settings(a.db)
	if c.PushUser != "private" || c.Feed == "" {
		t.Fatal("lost encrypted credentials")
	}
	if a.db.QueryRow("SELECT hash FROM sessions").Scan(new(string)) != sql.ErrNoRows {
		t.Fatal("session restored")
	}
	raw[len(raw)-1] ^= 1
	if err = a.restore(raw, pass); err == nil {
		t.Fatal("tampering accepted")
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (fn transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }
func TestJobsAndReminders(t *testing.T) {
	a := testApp(t, true)
	c, _, _ := settings(a.db)
	c.Webhook = "https://example.org"
	c.Clock = "09:00"
	if err := saveConfig(a.db, c); err != nil {
		t.Fatal(err)
	}
	s := fixture(3)
	s.Trial = s.Anchor
	if err := saveSub(a.db, s); err != nil {
		t.Fatal(err)
	}
	if len(reminders([]billing.Subscription{s}, c, a.now().Add(-2*time.Hour))) != 0 {
		t.Fatal("too early")
	}
	calls := 0
	prev := remote
	defer func() { remote = prev }()
	remote = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		raw, _ := io.ReadAll(r.Body)
		if !bytes.Contains(raw, []byte("Testphase")) {
			t.Error(string(raw))
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("ok"))}, nil
	})}
	for range 2 {
		if err := a.tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 1 {
		t.Fatal("duplicate or missing reminder", calls)
	}
	files, err := filepath.Glob(filepath.Join(a.backups, "daily-*.subora"))
	if err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	if len(reminders([]billing.Subscription{s}, c, a.now().Add(24*time.Hour))) != 1 {
		t.Fatal("missed reminder")
	}
	s.Stop("2026-01-01", "2026-01-04")
	if len(reminders([]billing.Subscription{s}, c, a.now())) != 0 {
		t.Fatal("cancelled reminder")
	}
}

func TestCurrencyAndFeed(t *testing.T) {
	rates, day, err := parseRates([]byte(`<Envelope><Cube><Cube time="2026-01-02"><Cube currency="USD" rate="1.25"/></Cube></Cube></Envelope>`))
	if err != nil || day != "2026-01-02" || rates["USD"] != 125000000 {
		t.Fatal(err, rates, day)
	}
	a := testApp(t, true)
	h := a.Handler()
	s := fixture(5)
	s.Name = "Name, with ;comma"
	if e := saveSub(a.db, s); e != nil {
		t.Fatal(e)
	}
	c, _, _ := settings(a.db)
	c.Feed = token()
	path := "/feed/" + c.Feed + ".ics"
	saveConfig(a.db, c)
	w := requestForm(h, "GET", path, nil, nil)
	if !strings.Contains(w.Body.String(), `Name\, with \;comma`) || strings.Contains(w.Body.String(), "12.99") {
		t.Fatal(w.Code)
	}
	c.Amounts = true
	saveConfig(a.db, c)
	if !strings.Contains(requestForm(h, "GET", path, nil, nil).Body.String(), "12.99 EUR") {
		t.Fatal("missing amount")
	}
	c.Feed = token()
	saveConfig(a.db, c)
	if requestForm(h, "GET", path, nil, nil).Code != 404 {
		t.Fatal("old token accepted")
	}
}

func TestScreens(t *testing.T) {
	a := testApp(t, true)
	h := a.Handler()
	s := fixture(5)
	if err := saveSub(a.db, s); err != nil {
		t.Fatal(err)
	}
	for _, panel := range []string{"general", "notifications", "category", "method", "display", "settings", "data", "about", "security"} {
		w := requestForm(h, "GET", "/?panel="+panel, nil, nil)
		if w.Code != 200 || strings.Contains(w.Body.String(), "ZgotmplZ") {
			t.Fatal(panel, w.Code)
		}
	}
}

func BenchmarkPages(b *testing.B) {
	a := testApp(b, true)
	h := a.Handler()
	err := transaction(a.db, func(tx *sql.Tx) error {
		for i := range 1000 {
			if err := saveSub(tx, fixture(i)); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		b.Fatal(err)
	}
	for _, target := range []string{"/", "/calendar", "/subscriptions", "/stats"} {
		b.Run("GET"+target, func(b *testing.B) {
			var durations []time.Duration
			for b.Loop() {
				start := time.Now()
				w := requestForm(h, "GET", target, nil, nil)
				if w.Code != 200 {
					b.Fatal(w.Code)
				}
				durations = append(durations, time.Since(start))
			}
			slices.Sort(durations)
			b.ReportMetric(float64(durations[(len(durations)-1)*95/100].Microseconds())/1000, "ms-p95")
		})
	}
}

func TestLeadTimeCatchUp(t *testing.T) {
	c := defaults("en")
	c.Due = "7,3,1"
	c.Trials = "off"
	now := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	s := fixture(2)
	list := reminders([]billing.Subscription{s}, c, now)
	if len(list) != 1 || !strings.HasSuffix(list[0].Key, "/3") {
		t.Fatal(list)
	}
	s.Trial = s.Anchor
	if len(reminders([]billing.Subscription{s}, c, now)) != 0 {
		t.Fatal("trial overrides ignored")
	}
	s.Reminder = "2,1"
	list = reminders([]billing.Subscription{s}, c, now)
	if len(list) != 1 || !strings.HasSuffix(list[0].Key, "/2") {
		t.Fatal(list)
	}
	list = reminders([]billing.Subscription{s}, c, now.AddDate(0, 0, 1))
	if len(list) != 1 || !strings.HasSuffix(list[0].Key, "/1") {
		t.Fatal(list)
	}
}

func TestProxyAndIntegrationBoundary(t *testing.T) {
	a := testApp(t, true)
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-For", "192.0.2.1, 192.0.2.2")
	req.RemoteAddr = "127.0.0.1:8080"
	if ip, secure := a.client(req); !secure || ip != "192.0.2.2" {
		t.Fatal(ip, secure)
	}
	req.RemoteAddr = "192.0.2.3:8080"
	if ip, secure := a.client(req); secure || ip != "192.0.2.3" {
		t.Fatal(ip, secure)
	}
	t.Setenv("SUBORA_LOCAL_TARGETS", "ntfy.home:8080")
	if !validTarget("http://ntfy.home:8080/topic") || validTarget("http://ntfy.home/topic") || validTarget("https://a:b@example.org") {
		t.Fatal("incorrect URL validation")
	}
	c := defaults("en")
	c.NtfyToken = "sensitive"
	c.Ntfy = "https://example.com/old"
	req.PostForm = url.Values{"section": {"notifications"}, "clock": {"09:00"}, "trials": {"1"}, "due": {"1"}, "ntfy": {"https://example.org/new"}}
	if err := a.preferences(req, &c); err != nil || c.NtfyToken != "" {
		t.Fatal("retained token", err)
	}
}

func TestTotalsAndScheduledPrice(t *testing.T) {
	a := testApp(t, true)
	c := defaults("en")
	annual := fixture(10)
	annual.Unit = "year"
	annual.Prices[0].Cents = 12000
	annual.Price(billing.Price{From: "2026-01-08", Cents: 14400})
	other := fixture(7)
	other.Currency = "USD"
	v := a.newView(httptest.NewRequest("GET", "/", nil), c, "", "app", false)
	if err := v.populate([]billing.Subscription{annual, other}); err != nil {
		t.Fatal(err)
	}
	if v.Total != 1000 || v.Expected != 14400 || v.Remaining != 14400 || !slices.Equal(v.Missing, []string{"USD"}) {
		t.Fatal(v.Total, v.Expected, v.Remaining, v.Missing)
	}
	c.Manual["USD"] = 1e8
	v = a.newView(httptest.NewRequest("GET", "/?period=year", nil), c, "", "app", false)
	if err := v.populate([]billing.Subscription{annual, other}); err != nil {
		t.Fatal(err)
	}
	if v.Total != 12000+12*1299 || v.Expected != 14400+1299 || len(v.Missing) != 0 {
		t.Fatal(v.Total, v.Expected)
	}
}
func TestAutomaticBackupRetentionAndPersistence(t *testing.T) {
	a := testApp(t, true)
	if err := a.configureBackup("local backup password", false); err != nil {
		t.Fatal(err)
	}
	material, err := os.ReadFile(a.keyPath())
	if err != nil || bytes.Contains(material, []byte("local backup password")) || len(material) != len(backupKey{}) {
		t.Fatal("expected derived key material", err)
	}
	if err := saveSub(a.db, fixture(4)); err != nil {
		t.Fatal(err)
	}
	if err := a.tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	a.now = func() time.Time { return time.Date(2026, 1, 10, 10, 0, 0, 0, time.UTC) }
	if err := a.tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(a.backups)
	if err != nil || len(entries) != 1 {
		t.Fatal(err, entries)
	}
	raw, err := os.ReadFile(filepath.Join(a.backups, entries[0].Name()))
	if err != nil || !bytes.HasPrefix(raw, []byte("SUB1")) {
		t.Fatal(err)
	}
	if data, err := unpack(raw, "local backup password"); err != nil || len(data.Subscriptions) != 1 {
		t.Fatal("automatic archive is not recoverable with its password", err)
	}
	if err = a.Close(); err != nil {
		t.Fatal(err)
	}
	b, err := Open(a.dir, "", "")
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	list, err := loadSubscriptions(b.db)
	if err != nil || len(list) != 1 || list[0].Name != "Service 4" {
		t.Fatal(err, list)
	}
}
func TestMalformedSubscriptionAndCSV(t *testing.T) {
	a := testApp(t, true)
	s := fixture(8)
	if err := saveSub(a.db, s); err != nil {
		t.Fatal(err)
	}
	c := defaults("en")
	req := httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{"name": {"Service"}, "anchor": {"2026-04-04"}, "amount": {"5.54"}, "currency": {"EUR"}, "id": {s.ID}, "cycle": {"custom"}, "every": {"0"}, "unit": {"week"}, "action": {"save"}}
	if err := a.edit(req, &c); err != errInput {
		t.Fatal(err)
	}
	rows, err := parseCSV([]byte("name,price,next,cycle\nTest,2.50,2026-02-01,weekly\nTest,3.50,2026-03-01,weekly"), nil, c, "2026-01-01", nil)
	if err != nil || rows.Count != 1 || rows.Lines[0].Sub.Unit != "week" || rows.Lines[1].State != "duplicate" {
		t.Fatal(err, rows)
	}
}

func TestForwardedHeadersAndLoginIsolation(t *testing.T) {
	a := testApp(t, true)
	req := httptest.NewRequest("POST", "/login", nil)
	req.RemoteAddr = "127.0.0.1:8000"
	if ip, _ := a.client(req); ip != "127.0.0.1" {
		t.Fatal(ip)
	}
	req.Header.Add("X-Forwarded-For", "192.0.2.3")
	req.Header.Add("X-Forwarded-For", "192.0.2.4, 127.0.0.2")
	if ip, _ := a.client(req); ip != "127.0.0.2" {
		t.Fatal(ip)
	}
	req.Header.Del("X-Forwarded-For")
	req.PostForm = url.Values{"password": {"legitimate login"}}
	for i := range 512 {
		a.attempts[fmt.Sprint(i)] = attempt{6, a.now().Add(time.Minute)}
	}
	if err := a.checkPassword(req, passwordHash("legitimate login", token())); err != nil {
		t.Fatal(err)
	}
	if err := a.checkPassword(req, "invalid"); err != errLogin || len(a.attempts) != 512 {
		t.Fatal(err, len(a.attempts))
	}
}

func TestDismissMultipleLeadsAndSafeRedirect(t *testing.T) {
	a := testApp(t, true)
	c := defaults("en")
	c.Due = "7,3,1"
	subs := []billing.Subscription{fixture(2)}
	list, err := a.alerts(subs, c, a.now())
	if err != nil || len(list) != 1 {
		t.Fatal(err, list)
	}
	req := httptest.NewRequest("POST", "/dismiss", nil)
	req.PostForm = url.Values{"event": {list[0].Key}}
	if err = a.dismiss(req, c); err != nil {
		t.Fatal(err)
	}
	if remaining, err := a.alerts(subs, c, a.now()); err != nil || len(remaining) != 0 {
		t.Fatal(remaining, err)
	}
	w := httptest.NewRecorder()
	redirect(w, req, "https:///stats")
	if w.Header().Get("Location") != "/" {
		t.Fatal(w.Header())
	}
}

func TestRestoreWhileNotificationIsInFlight(t *testing.T) {
	a := testApp(t, true)
	raw, err := a.archive("")
	if err != nil {
		t.Fatal(err)
	}
	c, _, _ := settings(a.db)
	c.Webhook = "https://example.org/hook"
	if err = saveConfig(a.db, c); err != nil {
		t.Fatal(err)
	}
	if err = saveSub(a.db, fixture(3)); err != nil {
		t.Fatal(err)
	}
	entered := make(chan struct{})
	release := make(chan struct{})
	prev := remote
	defer func() { remote = prev }()
	remote = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		close(entered)
		<-release
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("ok"))}, nil
	})}
	done := make(chan error, 1)
	go func() { done <- a.tick(context.Background()) }()
	select {
	case <-entered:
	case e := <-done:
		t.Fatalf("notification was not dispatched: %v", e)
	}
	if a.jobsMu.TryLock() {
		a.jobsMu.Unlock()
		close(release)
		<-done
		t.Fatal("restore can race with job")
	}
	h := a.Handler()
	response := requestForm(h, "GET", "/", nil, nil)
	close(release)
	if err = <-done; err != nil {
		t.Fatal(err)
	}
	if response.Code != 200 {
		t.Fatal(response.Code)
	}
	if err = a.restore(raw, ""); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = a.db.QueryRow("SELECT (SELECT COUNT(*) FROM deliveries) + (SELECT COUNT(*) FROM jobs)").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
}

func TestGeneralAndManualRateForms(t *testing.T) {
	a := testApp(t, true)
	h := a.Handler()
	page := requestForm(h, "GET", "/?panel=general", nil, nil)
	csrf := regexp.MustCompile(`name="csrf" value="([a-f0-9]+)"`).FindStringSubmatch(page.Body.String())[1]
	for _, tc := range []struct {
		name string
		form url.Values
		rate int64
	}{
		{"general", url.Values{"section": {"general"}, "zone": {"Europe/London"}, "currency": {"GBP"}, "auto": {"1"}}, 0},
		{"add", url.Values{"section": {"rate"}, "currency": {"usd"}, "value": {"1,125"}}, 112500000},
		{"change", url.Values{"section": {"rate"}, "currency": {"USD"}, "value": {"1.25"}}, 125000000},
		{"clear", url.Values{"section": {"rate"}, "currency": {"USD"}, "value": {""}}, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tc.form.Set("csrf", csrf)
			w := requestForm(h, "POST", "/settings", tc.form, page.Result().Cookies())
			if w.Code != 303 {
				t.Fatalf("save failed: HTTP %d", w.Code)
			}
			c, _, err := settings(a.db)
			if err != nil || c.Language != "de" || c.Currency != "GBP" || c.Zone != "Europe/London" || !c.AutoRates || c.Manual["USD"] != tc.rate {
				t.Fatal(err, c)
			}
		})
	}
}

func TestPrepaidDefaultAndMigration(t *testing.T) {
	for _, lang := range []string{"en", "de"} {
		c := defaults(lang)
		if !c.valid() || !slices.Contains(c.Methods, "Prepaid") {
			t.Fatalf("defaults(%q) missing Prepaid: %v", lang, c.Methods)
		}
	}
	for _, tc := range []struct {
		name    string
		methods []string
		want    []string
	}{
		{
			name:    "adds prepaid to existing database",
			methods: []string{"PayPal", "Kreditkarte", "Lastschrift"},
			want:    []string{"PayPal", "Kreditkarte", "Lastschrift", "Prepaid"},
		},
		{
			name:    "does not duplicate existing prepaid",
			methods: []string{"PayPal", "Prepaid"},
			want:    []string{"PayPal", "Prepaid"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			db, err := sql.Open("sqlite3", filepath.Join(dir, "subora.db"))
			if err != nil {
				t.Fatal(err)
			}
			sql1, err := os.ReadFile(filepath.Join("..", "..", "migrations", "001.sql"))
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec(string(sql1) + "\nPRAGMA user_version=1"); err != nil {
				t.Fatal(err)
			}
			c := defaults("de")
			c.Methods = tc.methods
			raw, _ := json.Marshal(c)
			if _, err = db.Exec("INSERT INTO settings (id,body) VALUES(1,?)", string(raw)); err != nil {
				t.Fatal(err)
			}
			if err = db.Close(); err != nil {
				t.Fatal(err)
			}
			a, err := Open(dir, "", "")
			if err != nil {
				t.Fatal(err)
			}
			defer a.Close()
			got, _, err := settings(a.db)
			if err != nil || !got.valid() || !slices.Equal(got.Methods, tc.want) {
				t.Fatalf("got %v (err=%v), want %v", got.Methods, err, tc.want)
			}
		})
	}
}

func TestPaidTrialFormsTotalsAndReminders(t *testing.T) {
	a := testApp(t, true)
	c, _, _ := settings(a.db)
	c.Due = "3"
	c.Trials = "7"
	if err := saveConfig(a.db, c); err != nil {
		t.Fatal(err)
	}

	// Create recurring paid trial using duration (3 months at 0.99, then 4.99).
	req := httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"action": {"save"}, "name": {"Audible"}, "amount": {"4,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-01"},
		"trial": {"1"}, "trial_amount": {"0,99"}, "trial_mode": {"recurring"},
		"trial_every": {"3"}, "trial_unit": {"month"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, err := loadSubscriptions(a.db)
	if err != nil || len(subs) != 1 {
		t.Fatal(err, subs)
	}
	s := subs[0]
	if s.Trial != "2026-04-01" || s.TrialCents != 99 || s.TrialOnce || s.RegularPriceAt("2026-01-01") != 499 {
		t.Fatalf("unexpected subscription: %+v", s)
	}

	// Dashboard counts paid trial in totals, expected, remaining and PaidTrials.
	v := a.newView(httptest.NewRequest("GET", "/", nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if v.Total != 99 || v.Expected != 99 || v.Remaining != 99 || v.Active != 0 || v.PaidTrials != 1 || v.Paying != 1 {
		t.Fatalf("unexpected dashboard: total=%d expected=%d remaining=%d active=%d paidTrials=%d paying=%d", v.Total, v.Expected, v.Remaining, v.Active, v.PaidTrials, v.Paying)
	}

	// Payment reminder during trial uses Due lead and 0.99; end of trial uses Trials lead and 4.99.
	mid := reminders(subs, c, time.Date(2026, 1, 29, 10, 0, 0, 0, time.UTC))
	if len(mid) != 1 || !strings.Contains(mid[0].Text, "Zahlung") || !strings.Contains(mid[0].Text, "0,99") {
		t.Fatalf("unexpected mid-trial reminder: %+v", mid)
	}
	end := reminders(subs, c, time.Date(2026, 3, 25, 10, 0, 0, 0, time.UTC))
	if len(end) != 1 || !strings.Contains(end[0].Text, "Testphase endet") || !strings.Contains(end[0].Text, "4,99") {
		t.Fatalf("unexpected trial-end reminder: %+v", end)
	}

	// Editing after the last reduced payment (next == Trial) succeeds without errors.
	a.now = func() time.Time { return time.Date(2026, 3, 5, 10, 0, 0, 0, time.UTC) }
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {s.ID}, "action": {"save"}, "name": {"Audible"}, "amount": {"5,49"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-01"},
		"trial": {"1"}, "trial_amount": {"0,99"}, "trial_mode": {"recurring"}, "trial_end": {"2026-04-01"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	updated, err := getSub(a.db, s.ID)
	if err != nil || len(updated.Prices) != 1 || updated.RegularPriceAt("2026-04-01") != 549 || updated.TrialCents != 99 {
		t.Fatalf("unexpected edited trial: %+v", updated)
	}

	// Create one-time paid trial and verify shortening trial_end on a later day works.
	a.now = func() time.Time { return time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC) }
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"action": {"save"}, "name": {"Spotify"}, "amount": {"10,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-01"},
		"trial": {"1"}, "trial_amount": {"0,99"}, "trial_mode": {"once"}, "trial_end": {"2026-04-01"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, _ = loadSubscriptions(a.db)
	once := subs[1]
	if !once.TrialOnce || once.Since != "2026-01-01" || once.Anchor != "2026-04-01" || once.Trial != "2026-04-01" {
		t.Fatalf("unexpected one-time trial: %+v", once)
	}
	a.now = func() time.Time { return time.Date(2026, 1, 2, 10, 0, 0, 0, time.UTC) }
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {once.ID}, "action": {"save"}, "name": {"Spotify"}, "amount": {"10,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-01"},
		"trial": {"1"}, "trial_amount": {"0,99"}, "trial_mode": {"once"}, "trial_end": {"2026-03-01"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	once, _ = getSub(a.db, once.ID)
	if once.Trial != "2026-03-01" || once.Anchor != "2026-03-01" || once.Since != "2026-01-01" {
		t.Fatalf("failed to shorten one-time trial: %+v", once)
	}

	// Create free trial using unified duration (1 month from start date).
	a.now = func() time.Time { return time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC) }
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"action": {"save"}, "name": {"FreeTrial"}, "amount": {"9,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-01"},
		"trial": {"1"}, "trial_every": {"1"}, "trial_unit": {"month"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, _ = loadSubscriptions(a.db)
	free := subs[2]
	if free.Trial != "2026-02-01" || free.Anchor != "2026-02-01" || free.TrialCents != 0 || free.Next("2026-01-01") != "2026-02-01" {
		t.Fatalf("unexpected free trial: %+v", free)
	}

	// Backup and restore preserve paid trial fields.
	raw, err := a.archive("secret backup pass")
	if err != nil {
		t.Fatal(err)
	}
	if err = a.restore(raw, "secret backup pass"); err != nil {
		t.Fatal(err)
	}
	restored, err := getSub(a.db, once.ID)
	if err != nil || !restored.TrialOnce || restored.TrialCents != 99 || restored.Trial != "2026-03-01" {
		t.Fatalf("backup lost trial fields: %+v", restored)
	}

	// Reject malformed trial submissions.
	for _, form := range []url.Values{
		{"action": {"save"}, "name": {"Bad"}, "amount": {"4,99"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-02"}, "trial": {"1"}, "trial_amount": {"0,99"}},
		{"action": {"save"}, "name": {"Bad"}, "amount": {"4,99"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-02"}, "trial": {"1"}, "trial_amount": {"0,99"}, "trial_end": {"2026-01-02"}},
		{"action": {"save"}, "name": {"Bad"}, "amount": {"4,99"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-02"}, "trial": {"1"}, "trial_amount": {"0,99"}, "trial_mode": {"invalid"}, "trial_end": {"2026-04-02"}},
		{"action": {"save"}, "name": {"BadFree"}, "amount": {"4,99"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-02"}, "trial": {"1"}},
	} {
		req = httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = form
		if err := a.edit(req, &c); err != errInput {
			t.Fatalf("expected errInput for %v, got %v", form, err)
		}
	}
}

func TestStartDateHistoryOverrideAndLookbackLimit(t *testing.T) {
	a := testApp(t, true)
	a.now = func() time.Time { return time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC) }
	c, _, _ := settings(a.db)

	// Reject start dates older than five years on creation, but accept the boundary.
	req := httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"action": {"save"}, "name": {"TooOld"}, "amount": {"10,00"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2021-12-19"},
	}
	if err := a.edit(req, &c); err != errInput {
		t.Fatalf("expected errInput for start date older than five years, got %v", err)
	}
	req.PostForm.Set("since", "2021-12-20")
	preview := httptest.NewRecorder()
	if err := a.previewSchedule(preview, req, c); err != nil || preview.Body.Len() == 0 {
		t.Fatalf("five-year start date cannot be previewed: %q, %v", preview.Body.String(), err)
	}

	// Create monthly subscription started 5 months ago; all past payments are populated without gaps.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"action": {"save"}, "name": {"Streaming"}, "amount": {"12,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-07-15"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, _ := loadSubscriptions(a.db)
	s := subs[0]
	if s.Next("2026-12-20") != "2027-01-15" {
		t.Fatalf("unexpected next: %s", s.Next("2026-12-20"))
	}

	v := a.newView(httptest.NewRequest("GET", "/subscriptions?edit="+s.ID, nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if len(v.History) != 6 || v.History[0].Day != "2026-12-15" || v.History[5].Day != "2026-07-15" || v.HistoryTotal != 6*1299 || v.OverrideNext != "" {
		t.Fatalf("unexpected history: %+v total=%d override=%s", v.History, v.HistoryTotal, v.OverrideNext)
	}

	// Backfill historical price: pin current price from 2026-10-01 first, then lower initial price from 2026-07-15.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {s.ID}, "action": {"save"}, "name": {"Streaming"}, "amount": {"12,99"}, "currency": {"EUR"},
		"effective": {"2026-10-01"}, "cycle": {"1-month"}, "since": {"2026-07-15"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {s.ID}, "action": {"save"}, "name": {"Streaming"}, "amount": {"9,99"}, "currency": {"EUR"},
		"effective": {"2026-07-15"}, "cycle": {"1-month"}, "since": {"2026-07-15"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, _ = loadSubscriptions(a.db)
	v = a.newView(httptest.NewRequest("GET", "/subscriptions?edit="+s.ID, nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if v.HistoryTotal != 3*999+3*1299 {
		t.Fatalf("expected backfilled total %d, got %d (%+v)", 3*999+3*1299, v.HistoryTotal, v.History)
	}

	// Next payment override shifts future payments without rewriting past payment days.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {s.ID}, "action": {"save"}, "name": {"Streaming"}, "amount": {"12,99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-07-15"}, "anchor": {"2027-01-01"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	subs, _ = loadSubscriptions(a.db)
	v = a.newView(httptest.NewRequest("GET", "/subscriptions?edit="+s.ID, nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if v.Focus.Next != "2027-01-01" || v.OverrideNext != "2027-01-01" || len(v.History) != 6 || v.History[0].Day != "2026-12-15" {
		t.Fatalf("override broke history: next=%s override=%s history=%+v", v.Focus.Next, v.OverrideNext, v.History)
	}

	// An existing start date older than five years remains editable, and payment history caps at 12 months.
	aged := billing.Subscription{
		ID: token(), Name: "Legacy", Currency: "EUR", Since: "2020-03-10", Created: "2020-03-10",
		Anchor: "2020-03-10", First: "2020-03-10", Unit: "month", Every: 1,
		Prices: []billing.Price{{From: "2020-03-10", Cents: 500}},
	}
	if err := saveSub(a.db, aged); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {aged.ID}, "action": {"save"}, "name": {"Legacy Renamed"}, "amount": {"5,00"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2020-03-10"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatalf("aged subscription edit failed: %v", err)
	}
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {aged.ID}, "action": {"save"}, "name": {"Legacy"}, "amount": {"5,00"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2021-01-10"},
	}
	if err := a.edit(req, &c); err != errInput {
		t.Fatalf("expected errInput when changing start date to more than five years ago, got %v", err)
	}
	subs, _ = loadSubscriptions(a.db)
	v = a.newView(httptest.NewRequest("GET", "/subscriptions?edit="+aged.ID, nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if len(v.History) != 12 || v.History[len(v.History)-1].Day != "2026-01-10" || v.History[0].Day != "2026-12-10" {
		t.Fatalf("aged history not capped at 12 months: %+v", v.History)
	}

	// Calendar clamps lookback to the 12-month window and clears Prev at the earliest month.
	cal := a.newView(httptest.NewRequest("GET", "/calendar?month=2024-05", nil), c, "", "app", false)
	if err := cal.populate(subs); err != nil {
		t.Fatal(err)
	}
	if cal.Month != "2026-01" || cal.Prev != "" || cal.Next != "2026-02" {
		t.Fatalf("calendar did not clamp lookback: month=%s prev=%s next=%s", cal.Month, cal.Prev, cal.Next)
	}

	// CSV accepts since-only, next-only, both (override) and aged since dates.
	csvData := "name,price,since,next,cycle\nSinceOnly,9.99,2026-06-15,,monthly\nNextOnly,4.99,,2027-01-05,monthly\nBothOverride,11.99,2026-08-10,2027-01-02,monthly\nAged,7.99,2022-05-01,,monthly\nNoDate,5.00,,,monthly\n"
	parsed, err := parseCSV([]byte(csvData), nil, c, "2026-12-20", nil)
	if err != nil || parsed.Count != 4 || parsed.Lines[4].State != "invalid" {
		t.Fatalf("unexpected CSV result: err=%v count=%d lines=%+v", err, parsed.Count, parsed.Lines)
	}
	if parsed.Lines[0].Sub.Next("2026-12-20") != "2027-01-15" || parsed.Lines[2].Sub.Next("2026-12-20") != "2027-01-02" || parsed.Lines[3].Sub.Since != "2022-05-01" {
		t.Fatalf("unexpected CSV schedules: %+v", parsed.Lines)
	}
}

func TestBrandIcons(t *testing.T) {
	entries, err := fs.ReadDir(web.Files, "static/icons")
	if err != nil {
		t.Fatal(err)
	}
	cssBytes, err := fs.ReadFile(web.Files, "static/style.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(cssBytes)

	svgFiles := map[string]bool{}
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".svg") {
			continue
		}
		key := strings.TrimSuffix(e.Name(), ".svg")
		svgFiles[key] = true
		if _, ok := brands[key]; !ok {
			t.Errorf("embedded icon %q is not registered in brands", e.Name())
		}
	}

	validClass := regexp.MustCompile(`^[a-z][a-z0-9]*$`)
	for key := range brands {
		if !svgFiles[key] {
			t.Errorf("brand %q is missing static/icons/%s.svg", key, key)
		}
		if !validClass.MatchString(key) {
			t.Errorf("brand key %q is not a valid CSS class identifier", key)
		}
		rule := regexp.MustCompile(`(?m)^\.` + regexp.QuoteMeta(key) + `[, ]`)
		if !rule.MatchString(css) {
			t.Errorf("brand %q is missing a CSS background rule in static/style.css", key)
		}
	}

	for alias, target := range brandAliases {
		if _, ok := brands[target]; !ok {
			t.Errorf("alias %q points to unknown brand %q", alias, target)
		}
	}

	cases := []struct {
		name, logo, manage string
	}{
		{"Netflix", "netflix", "https://www.netflix.com/youraccount"},
		{"Apple Music", "applemusic", "https://account.apple.com/"},
		{"Apple TV+", "appletv", "https://account.apple.com/"},
		{"Apple One", "apple", "https://account.apple.com/"},
		{"YouTube Music", "youtubemusic", "https://www.youtube.com/paid_memberships"},
		{"YouTube Premium", "youtube", "https://www.youtube.com/paid_memberships"},
		{"Google Drive", "googledrive", "https://play.google.com/store/account/subscriptions"},
		{"Google Gemini Advanced", "gemini", ""},
		{"Google One", "google", "https://play.google.com/store/account/subscriptions"},
		{"1Password Family", "onepassword", ""},
		{"Paramount+", "paramount", ""},
		{"RTL+", "rtl", ""},
		{"HBO Max", "hbo", ""},
		{"Claude Pro", "claude", ""},
		{"Anthropic API", "claude", ""},
		{"OpenAI API", "openai", ""},
		{"ChatGPT Plus", "openai", ""},
		{"Humble Bundle", "humblebundle", ""},
		{"Humble Choice", "humblebundle", ""},
		{"Deutsche Bahn", "deutschebahn", ""},
		{"BahnCard 50", "deutschebahn", ""},
		{"Deutsche Telekom", "telekom", ""},
		{"MagentaTV", "telekom", ""},
		{"American Express Gold", "amex", ""},
		{"Amex Platinum", "amex", ""},
		{"PlayStation Plus", "playstation", ""},
		{"PS Plus Essential", "playstation", ""},
		{"Home Assistant Cloud", "homeassistant", ""},
		{"Ko-fi", "kofi", ""},
		{"Chess.com Diamond", "chess", ""},
		{"Tutanota", "tuta", ""},
		{"Readly", "readly", ""},
		{"Tripod", "tripod", ""},
		{"WOW", "wow", ""},
		{"Posteo", "posteo", ""},
		{"HP Instant Ink", "hp", ""},
		{"Infuse", "infuse", ""},
		{"Timepage", "timepage", ""},
		{"Amazon Prime", "amazon", ""},
		{"Prime Video", "amazon", ""},
		{"TickTick", "ticktick", ""},
		{"Mullvad", "mullvad", ""},
		{"Not Boring", "notboring", ""},
		{"Unknown Local Gym", "", ""},
	}
	for _, tc := range cases {
		logo, manage := matchBrand(tc.name)
		if logo != tc.logo || manage != tc.manage {
			t.Errorf("matchBrand(%q) = (%q, %q), want (%q, %q)", tc.name, logo, manage, tc.logo, tc.manage)
		}
	}
}
func TestScheduleEditRegressions(t *testing.T) {
	t.Run("clear override after coincident short month", func(t *testing.T) {
		s := billing.Subscription{Since: "2026-01-31", Created: "2026-01-31", Anchor: "2026-02-28", First: "2026-02-28", Unit: "month", Every: 1}
		req := httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = url.Values{"since": {"2026-01-31"}, "cycle": {"1-month"}}
		if err := readSchedule(req, &s, "2026-02-10", false); err != nil {
			t.Fatal(err)
		}
		if got := s.Next("2026-03-01"); got != "2026-03-31" {
			t.Errorf("next = %s, want March 31", got)
		}
	})
	t.Run("save existing recurring trial", func(t *testing.T) {
		s := billing.Subscription{Since: "2026-01-10", Created: "2026-01-10", Anchor: "2026-01-15", First: "2026-01-15", Unit: "month", Every: 1, Trial: "2026-05-15", TrialCents: 100}
		req := httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = url.Values{"since": {"2026-01-10"}, "cycle": {"1-month"}, "trial": {"1"}, "trial_end": {"2026-05-15"}, "trial_amount": {"1.00"}}
		if err := readSchedule(req, &s, "2026-02-01", false); err != nil {
			t.Fatal(err)
		}
		if got := s.Next("2026-02-01"); got != "2026-02-15" {
			t.Errorf("next = %s, want February 15", got)
		}
	})
	t.Run("move start past future price", func(t *testing.T) {
		s := billing.Subscription{Since: "2026-01-10", Created: "2026-01-10", Anchor: "2026-01-10", First: "2026-01-10", Unit: "month", Every: 1, Currency: "EUR", Prices: []billing.Price{{From: "2026-01-10", Cents: 1000}, {From: "2026-03-01", Cents: 2000}}}
		req := httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = url.Values{"name": {"Streaming"}, "since": {"2026-04-10"}, "cycle": {"1-month"}, "amount": {"10.00"}, "currency": {"EUR"}}
		if err := readSubscription(req, &s, &Config{}, "2026-02-01", false); err != nil {
			t.Fatal(err)
		}
		if got := s.PriceAt("2026-04-10"); got != 2000 {
			t.Errorf("new start price = %d, want 2000", got)
		}
	})
}

func TestSchedulePreviewPreservesCompletedTrialHistory(t *testing.T) {
	a := testApp(t, true)
	a.now = func() time.Time { return time.Date(2026, 6, 12, 10, 0, 0, 0, time.UTC) }
	s := fixture(0)
	s.Since, s.Created = "2026-01-10", "2026-01-10"
	s.Trial, s.Anchor, s.First = "2026-04-15", "2026-04-15", "2026-04-15"
	if err := saveSub(a.db, s); err != nil {
		t.Fatal(err)
	}
	h := a.Handler()
	w := requestForm(h, "GET", "/subscriptions?edit="+s.ID, nil, nil)
	want := "Nächste Zahlung: 15.06.2026 · 2 bisherige Zahlungen"
	stamp := regexp.MustCompile(`name="csrf" value="([a-f0-9]+)"`).FindStringSubmatch(w.Body.String())
	if w.Code != http.StatusOK || len(stamp) != 2 || !strings.Contains(w.Body.String(), want) {
		t.Fatalf("initial preview missing: %d", w.Code)
	}
	params := url.Values{"id": {s.ID}, "since": {string(s.Since)}, "cycle": {"1-month"}, "csrf": {stamp[1]}}
	w = requestForm(h, "POST", "/subscription/preview", params, w.Result().Cookies())
	if w.Code != http.StatusOK || w.Body.String() != want {
		t.Fatalf("live preview: %d %q", w.Code, w.Body.String())
	}
}

func TestRecurringTrialStartsRegularCadenceOnSelectedDate(t *testing.T) {
	req := httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"name": {"Audible"}, "amount": {"4.99"}, "currency": {"EUR"},
		"cycle": {"1-month"}, "since": {"2026-01-10"}, "trial": {"1"},
		"trial_amount": {"0.99"}, "trial_end": {"2026-03-15"},
	}
	s := billing.Subscription{Created: "2026-01-01"}
	if err := readSubscription(req, &s, &Config{}, s.Created, true); err != nil {
		t.Fatal(err)
	}
	for day, want := range map[billing.Day]billing.Day{
		"2026-02-11": "2026-03-10", "2026-03-11": "2026-03-15", "2026-03-16": "2026-04-15",
	} {
		if got := s.Next(day); got != want {
			t.Errorf("next from %s = %s, want %s", day, got, want)
		}
	}
}

func TestFreeAndDiscountedPeriodsApp(t *testing.T) {
	a := testApp(t, true)
	a.now = func() time.Time { return time.Date(2026, 1, 15, 10, 0, 0, 0, time.UTC) }
	c, _, _ := settings(a.db)
	c.Due = "3"
	c.Trials = "7"
	if err := saveConfig(a.db, c); err != nil {
		t.Fatal(err)
	}

	// Create Humble Choice (9.99/mo on 1st) and ChatGPT Plus (20.00/mo on 10th).
	for _, form := range []url.Values{
		{"action": {"save"}, "name": {"Humble Choice"}, "amount": {"9,99"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-01"}},
		{"action": {"save"}, "name": {"ChatGPT Plus"}, "amount": {"20,00"}, "currency": {"EUR"}, "cycle": {"1-month"}, "since": {"2026-01-10"}},
	} {
		req := httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = form
		if err := a.edit(req, &c); err != nil {
			t.Fatal(err)
		}
	}
	subs, err := loadSubscriptions(a.db)
	if err != nil || len(subs) != 2 {
		t.Fatal(err, subs)
	}
	humble, gpt := subs[0], subs[1]

	// Skip February on Humble Choice without cancelling.
	req := httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {humble.ID}, "action": {"add-period"},
		"period_from": {"2026-02-01"}, "period_every": {"1"}, "period_unit": {"month"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	// Add a 2-month 50% discount on ChatGPT Plus starting Feb 10.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{
		"id": {gpt.ID}, "action": {"add-period"},
		"period_amount": {"10,00"}, "period_mode": {"recurring"},
		"period_from": {"2026-02-10"}, "period_until": {"2026-04-10"},
	}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}

	// Check view in February (during both periods).
	a.now = func() time.Time { return time.Date(2026, 2, 12, 10, 0, 0, 0, time.UTC) }
	subs, _ = loadSubscriptions(a.db)
	v := a.newView(httptest.NewRequest("GET", "/", nil), c, "", "app", false)
	if err := v.populate(subs); err != nil {
		t.Fatal(err)
	}
	if v.Total != 1000 || v.Expected != 1000 || v.Remaining != 0 || v.Active != 1 || v.Paying != 1 {
		t.Fatalf("unexpected Feb dashboard: total=%d expected=%d remaining=%d active=%d paying=%d", v.Total, v.Expected, v.Remaining, v.Active, v.Paying)
	}

	// Verify status filters ("free", "discounted", "active") and rendered edit dialog.
	for status, wantCount := range map[string]int{"free": 1, "discounted": 1, "active": 1} {
		fv := a.newView(httptest.NewRequest("GET", "/subscriptions?status="+status, nil), c, "", "app", false)
		if err := fv.populate(subs); err != nil {
			t.Fatal(err)
		}
		if len(fv.Rows) != wantCount {
			t.Fatalf("status=%s got %d rows, want %d", status, len(fv.Rows), wantCount)
		}
	}
	h := a.Handler()
	if body := requestForm(h, "GET", "/subscriptions?edit="+humble.ID, nil, nil).Body.String(); !strings.Contains(body, "Kostenlos · Regulär ab 01.03.2026") {
		t.Fatalf("missing active free period heading")
	}
	if body := requestForm(h, "GET", "/subscriptions?edit="+gpt.ID, nil, nil).Body.String(); !strings.Contains(body, "Aktiv · Rabattiert · Regulär ab 10.04.2026") || !strings.Contains(body, `value="20,00"`) {
		t.Fatalf("missing active discount heading or regular price")
	}

	// Reminders notify before free/discounted period ends, and fall back to Due if Trials is off.
	freeEnd := reminders(subs, c, time.Date(2026, 2, 22, 10, 0, 0, 0, time.UTC))
	if len(freeEnd) != 1 || !strings.Contains(freeEnd[0].Text, "Kostenloser Zeitraum endet") || !strings.Contains(freeEnd[0].Text, "9,99") {
		t.Fatalf("unexpected free-period-end reminder: %+v", freeEnd)
	}
	cNoTrials := c
	cNoTrials.Trials = "off"
	freeEndFallback := reminders(subs, cNoTrials, time.Date(2026, 2, 26, 10, 0, 0, 0, time.UTC))
	if len(freeEndFallback) != 1 || !strings.Contains(freeEndFallback[0].Text, "Kostenloser Zeitraum endet") {
		t.Fatalf("expected Due fallback when Trials=off, got %+v", freeEndFallback)
	}
	discEnd := reminders(subs, c, time.Date(2026, 4, 3, 10, 0, 0, 0, time.UTC))
	if len(discEnd) != 1 || !strings.Contains(discEnd[0].Text, "Rabattzeitraum endet") || !strings.Contains(discEnd[0].Text, "20,00") {
		t.Fatalf("unexpected discount-end reminder: %+v", discEnd)
	}

	// In March, Humble Choice has resumed automatically and Feb period moves to PastPeriods.
	a.now = func() time.Time { return time.Date(2026, 3, 5, 10, 0, 0, 0, time.UTC) }
	vEdit := a.newView(httptest.NewRequest("GET", "/subscriptions?edit="+humble.ID, nil), c, "", "app", false)
	if err := vEdit.populate(subs); err != nil {
		t.Fatal(err)
	}
	if vEdit.Focus.Status != "active" || vEdit.Focus.Next != "2026-04-01" || len(vEdit.PastPeriods) != 1 || len(vEdit.UpcomingPeriods) != 0 {
		t.Fatalf("unexpected March edit view: status=%s next=%s past=%v upcoming=%v", vEdit.Focus.Status, vEdit.Focus.Next, vEdit.PastPeriods, vEdit.UpcomingPeriods)
	}
	if len(vEdit.History) != 2 || vEdit.HistoryTotal != 2*999 {
		t.Fatalf("expected 2 payments (Jan+Mar), got %+v", vEdit.History)
	}

	// Backup/restore and CSV export/import round-trip free status, regular price for discounted subs, and Periods.
	a.now = func() time.Time { return time.Date(2026, 2, 12, 10, 0, 0, 0, time.UTC) }
	csvRec := httptest.NewRecorder()
	if err := a.exportCSV(csvRec, false); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(csvRec.Body.String(), ",9.99,EUR,2026-03-01,") || !strings.Contains(csvRec.Body.String(), ",free,") {
		t.Fatalf("unexpected free CSV export: %s", csvRec.Body.String())
	}
	if !strings.Contains(csvRec.Body.String(), ",20.00,EUR,2026-03-10,") {
		t.Fatalf("expected discounted sub to export regular price 20.00, got: %s", csvRec.Body.String())
	}
	parsed, err := parseCSV(csvRec.Body.Bytes(), nil, c, "2026-02-12", nil)
	if err != nil || parsed.Count != 2 || parsed.Lines[0].Sub.Status("2026-02-12") != "free" || parsed.Lines[0].Sub.Next("2026-02-12") != "2026-03-01" || parsed.Lines[1].Sub.RegularPriceAt("2026-02-12") != 2000 {
		t.Fatalf("unexpected CSV re-import: err=%v lines=%+v", err, parsed.Lines)
	}
	// CSV import with status=free and missing next date keeps free status until next regular billing date.
	freeNoNext, err := parseCSV([]byte("name,price,since,status,cycle\nHumble,9.99,2026-01-01,free,monthly"), nil, c, "2026-02-12", nil)
	if err != nil || freeNoNext.Count != 1 || freeNoNext.Lines[0].Sub.Status("2026-02-12") != "free" || freeNoNext.Lines[0].Sub.Next("2026-02-12") != "2026-03-01" {
		t.Fatalf("unexpected free-without-next CSV import: err=%v lines=%+v", err, freeNoNext.Lines)
	}
	archiveRaw, err := a.archive("backup-pass-long")
	if err != nil {
		t.Fatal(err)
	}
	if err := a.restore(archiveRaw, "backup-pass-long"); err != nil {
		t.Fatal(err)
	}
	restored, err := getSub(a.db, gpt.ID)
	if err != nil || len(restored.Periods) != 1 || restored.Periods[0].Cents != 1000 {
		t.Fatalf("backup lost periods: %+v (%v)", restored, err)
	}

	// Non-aligned period end notifies at p.Until rather than waiting for the next cadence payment.
	nonAligned := billing.Subscription{
		ID: token(), Name: "NonAligned", Currency: "EUR", Since: "2026-01-01", Created: "2026-01-01",
		Anchor: "2026-01-01", First: "2026-01-01", Unit: "month", Every: 1,
		Prices:  []billing.Price{{From: "2026-01-01", Cents: 999}},
		Periods: []billing.Period{{From: "2026-02-01", Until: "2026-02-15"}},
	}
	midFeb := reminders([]billing.Subscription{nonAligned}, c, time.Date(2026, 2, 8, 10, 0, 0, 0, time.UTC))
	if len(midFeb) != 1 || !strings.Contains(midFeb[0].Text, "Kostenloser Zeitraum endet · 15.02.2026") {
		t.Fatalf("expected non-aligned period-end reminder on Feb 15, got %+v", midFeb)
	}

	// Cancelled subscription with an active free/discounted period shows period status in edit view and rejects periods extending past End.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{"id": {gpt.ID}, "action": {"cancel"}, "end": {"2026-04-09"}}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	if body := requestForm(h, "GET", "/subscriptions?edit="+gpt.ID, nil, nil).Body.String(); !strings.Contains(body, "Gekündigt · 09.04.2026 · Rabattiert") || strings.Contains(body, "Regulär ab 10.04.2026") {
		t.Fatalf("unexpected cancelled+discounted heading in edit dialog")
	}
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{"id": {gpt.ID}, "action": {"add-period"}, "period_from": {"2026-04-09"}, "period_until": {"2026-04-11"}}
	if err := a.edit(req, &c); err != errInput {
		t.Fatalf("expected errInput for period extending past End, got %v", err)
	}
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{"id": {gpt.ID}, "action": {"resume"}}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}

	// Remove period and reject malformed period forms.
	req = httptest.NewRequest("POST", "/subscription", nil)
	req.PostForm = url.Values{"id": {humble.ID}, "action": {"remove-period"}, "from": {"2026-02-01"}}
	if err := a.edit(req, &c); err != nil {
		t.Fatal(err)
	}
	humbleAfter, _ := getSub(a.db, humble.ID)
	if len(humbleAfter.Periods) != 0 {
		t.Fatalf("period not removed: %+v", humbleAfter.Periods)
	}
	for _, bad := range []url.Values{
		{"id": {humble.ID}, "action": {"add-period"}, "period_from": {"2025-12-01"}, "period_until": {"2026-01-01"}},
		{"id": {humble.ID}, "action": {"add-period"}, "period_from": {"2026-02-01"}, "period_until": {"2026-02-01"}},
		{"id": {gpt.ID}, "action": {"add-period"}, "period_from": {"2026-03-01"}, "period_until": {"2026-05-01"}},
		{"id": {humble.ID}, "action": {"add-period"}, "period_from": {"2026-02-01"}, "period_until": {"2026-03-01"}, "period_amount": {"5,00"}, "period_mode": {"bad"}},
		{"id": {humble.ID}, "action": {"remove-period"}, "from": {"2026-02-01"}},
	} {
		req = httptest.NewRequest("POST", "/subscription", nil)
		req.PostForm = bad
		if err := a.edit(req, &c); err != errInput {
			t.Fatalf("expected errInput for %v, got %v", bad, err)
		}
	}
}

func TestDefaultCancellationEnd(t *testing.T) {
	a := testApp(t, true)
	a.now = func() time.Time { return time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC) }
	today := billing.Day("2026-12-26")

	cases := []struct {
		name      string
		sub       billing.Subscription
		wantValue billing.Day
	}{
		{
			name: "yearly mid-term",
			sub: billing.Subscription{
				Name: "Not Boring", Since: "2026-06-29", Created: "2026-06-29",
				Anchor: "2026-06-29", First: "2026-06-29", Every: 1, Unit: "year",
				Currency: "EUR", Prices: []billing.Price{{From: "2026-06-29", Cents: 3499}},
			},
			wantValue: "2027-06-28",
		},
		{
			name: "yearly started today",
			sub: billing.Subscription{
				Name: "Annual Today", Since: today, Created: today,
				Anchor: today, First: today, Every: 1, Unit: "year",
				Currency: "EUR", Prices: []billing.Price{{From: today, Cents: 5000}},
			},
			wantValue: "2027-12-25",
		},
		{
			name: "daily started today",
			sub: billing.Subscription{
				Name: "Daily Today", Since: today, Created: today,
				Anchor: today, First: today, Every: 1, Unit: "day",
				Currency: "EUR", Prices: []billing.Price{{From: today, Cents: 100}},
			},
			wantValue: today,
		},
		{
			name: "free trial",
			sub: billing.Subscription{
				Name: "Free Trial", Since: "2026-12-20", Created: "2026-12-20",
				Anchor: "2027-01-20", First: "2027-01-20", Trial: "2027-01-20",
				Every: 1, Unit: "year", Currency: "EUR",
				Prices: []billing.Price{{From: "2026-12-20", Cents: 6000}},
			},
			wantValue: "2027-01-19",
		},
		{
			name: "one-time paid trial starting today",
			sub: billing.Subscription{
				Name: "Paid Trial", Since: today, Created: today,
				Anchor: "2027-03-26", First: "2027-03-26", Trial: "2027-03-26",
				TrialCents: 99, TrialOnce: true, Every: 1, Unit: "month", Currency: "EUR",
				Prices: []billing.Price{{From: today, Cents: 999}},
			},
			wantValue: "2027-03-25",
		},
		{
			name: "recurring paid trial",
			sub: billing.Subscription{
				Name: "Recurring Trial", Since: "2026-12-10", Created: "2026-12-10",
				Anchor: "2026-12-10", First: "2026-12-10", Trial: "2027-03-10",
				TrialCents: 99, TrialTransition: true, Every: 1, Unit: "month", Currency: "EUR",
				Prices: []billing.Price{{From: "2026-12-10", Cents: 499}},
			},
			wantValue: "2027-01-09",
		},
		{
			name: "overridden next payment anchor",
			sub: billing.Subscription{
				Name: "Shifted Annual", Since: "2026-06-29", Created: "2026-06-29",
				Anchor: "2027-08-15", First: "2027-08-15", Every: 1, Unit: "year", Currency: "EUR",
				Prices: []billing.Price{{From: "2026-06-29", Cents: 3499}},
			},
			wantValue: "2027-08-14",
		},
		{
			name: "active free period",
			sub: billing.Subscription{
				Name: "Free Period", Since: "2026-11-26", Created: "2026-11-26",
				Anchor: "2026-11-26", First: "2026-11-26", Every: 1, Unit: "month", Currency: "EUR",
				Prices:  []billing.Price{{From: "2026-11-26", Cents: 999}},
				Periods: []billing.Period{{From: today, Until: "2027-02-26"}},
			},
			wantValue: "2027-02-25",
		},
		{
			name: "future start date",
			sub: billing.Subscription{
				Name: "Future Yearly", Since: "2027-02-01", Created: today,
				Anchor: "2027-02-01", First: "2027-02-01", Every: 1, Unit: "year",
				Currency: "EUR", Prices: []billing.Price{{From: "2027-02-01", Cents: 2000}},
			},
			wantValue: "2028-01-31",
		},
		{
			name: "paused",
			sub: billing.Subscription{
				Name: "Paused", Since: "2026-06-01", Created: "2026-06-01",
				Anchor: "2026-06-01", First: "2026-06-01", Every: 1, Unit: "year",
				Currency: "EUR", Prices: []billing.Price{{From: "2026-06-01", Cents: 2000}},
				Pauses: []billing.Pause{{From: today}},
			},
			wantValue: "",
		},
		{
			name: "already cancelled keeps saved end",
			sub: billing.Subscription{
				Name: "Cancelled", Since: "2026-06-29", Created: "2026-06-29",
				Anchor: "2026-06-29", First: "2026-06-29", Every: 1, Unit: "year",
				End: "2027-03-15", Pauses: []billing.Pause{{From: today}},
				Currency: "EUR", Prices: []billing.Price{{From: "2026-06-29", Cents: 3499}},
			},
			wantValue: "2027-03-15",
		},
	}

	h := a.Handler()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := tc.sub
			s.ID = token()
			if err := saveSub(a.db, s); err != nil {
				t.Fatal(err)
			}
			w := requestForm(h, "GET", "/subscriptions?edit="+s.ID, nil, nil)
			if w.Code != http.StatusOK {
				t.Fatalf("status = %d", w.Code)
			}
			wantAttr := fmt.Sprintf(`<input type="date" name="end" required value="%s">`, tc.wantValue)
			if !strings.Contains(w.Body.String(), wantAttr) {
				t.Fatalf("missing %s in edit response", wantAttr)
			}
		})
	}
}

func TestEditViewServiceIcon(t *testing.T) {
	a := testApp(t, true)
	h := a.Handler()

	base := billing.Subscription{
		Since: "2026-01-01", Created: "2026-01-01",
		Anchor: "2026-01-01", First: "2026-01-01", Every: 1, Unit: "month",
		Currency: "EUR", Prices: []billing.Price{{From: "2026-01-01", Cents: 1299}},
	}
	cases := []struct {
		name     string
		subName  string
		icon     string
		wantLogo string
	}{
		{
			name:     "matched brand icon",
			subName:  "Netflix",
			wantLogo: `<span class="logo netflix" aria-hidden="true"><img src="/static/icons/netflix.svg" alt=""></span>`,
		},
		{
			name:     "uploaded custom icon",
			subName:  "Cloud Drive",
			icon:     "custom123",
			wantLogo: `<span class="logo" aria-hidden="true"><img src="/icons/custom123" alt=""></span>`,
		},
		{
			name:     "uploaded icon overrides matched brand",
			subName:  "Netflix",
			icon:     "override456",
			wantLogo: `<span class="logo netflix" aria-hidden="true"><img src="/icons/override456" alt=""></span>`,
		},
		{
			name:     "fallback initials",
			subName:  "Cloud Drive",
			wantLogo: `<span class="logo" aria-hidden="true">CL</span>`,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := base
			s.ID = token()
			s.Name = tc.subName
			s.Icon = tc.icon
			if err := saveSub(a.db, s); err != nil {
				t.Fatal(err)
			}
			w := requestForm(h, "GET", "/subscriptions?edit="+s.ID, nil, nil)
			if w.Code != http.StatusOK {
				t.Fatalf("status = %d", w.Code)
			}
			body := w.Body.String()
			_, form, ok := strings.Cut(body, `<form action="/subscription" id="edit"`)
			if !ok {
				t.Fatal("missing edit form")
			}
			wantBlock := tc.wantLogo + "\n      <input id=\"service-name\" name=\"name\""
			if !strings.Contains(form, wantBlock) {
				t.Fatalf("expected %q next to service name input", tc.wantLogo)
			}
		})
	}

	t.Run("new subscription omits empty icon", func(t *testing.T) {
		w := requestForm(h, "GET", "/subscriptions?edit=new", nil, nil)
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d", w.Code)
		}
		_, form, ok := strings.Cut(w.Body.String(), `<form action="/subscription" id="edit"`)
		if !ok {
			t.Fatal("missing edit form")
		}
		if strings.Contains(form, `class="logo`) {
			t.Fatal("did not expect logo placeholder on new subscription form")
		}
	})
}

func TestServiceInputDisables1PasswordInline(t *testing.T) {
	a := testApp(t, true)
	w := requestForm(a.Handler(), "GET", "/subscriptions?edit=new", nil, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d", w.Code)
	}
	want := `<input id="service-name" name="name" list="services" required value="" maxlength="100" placeholder="Netflix, Spotify, …" autocomplete="off" data-1p-ignore autofocus>`
	if !strings.Contains(w.Body.String(), want) {
		t.Fatalf("missing service input with data-1p-ignore")
	}
}
