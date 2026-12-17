package app

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/ranitzky/subora/internal/billing"
)

var Version = "dev"

func allowedLocal(host string) bool {
	return host != "" && slices.Contains(strings.Split(os.Getenv("SUBORA_LOCAL_TARGETS"), ","), host)
}

func validTarget(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && len(raw) <= 2048 && u.User == nil && u.Hostname() != "" && (u.Scheme == "https" || u.Scheme == "http" && allowedLocal(u.Host))
}

// Dial the IP that was checked, without a second DNS lookup or proxy redirects.
func safeDial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		ip = ip.Unmap()
		if !ip.IsGlobalUnicast() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() {
			continue
		}
		if ip.IsPrivate() && !allowedLocal(addr) {
			continue
		}
		if netip.MustParsePrefix("100.64.0.0/10").Contains(ip) || netip.MustParsePrefix("64:ff9b::/96").Contains(ip) {
			continue
		}
		conn, e := (&net.Dialer{Timeout: 4 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if e == nil {
			return conn, nil
		}
	}
	return nil, errors.New("target unreachable or disallowed")
}

var remote = &http.Client{Timeout: 8 * time.Second, Transport: &http.Transport{DialContext: safeDial, DisableKeepAlives: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func request(ctx context.Context, target string, body, kind, bearer string) ([]byte, error) {
	if !validTarget(target) {
		return nil, errInput
	}
	method := "GET"
	if body != "" {
		method = "POST"
	}
	req, err := http.NewRequestWithContext(ctx, method, target, strings.NewReader(body))
	if err != nil {
		return nil, errInput
	}
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	res, err := remote.Do(req)
	if err != nil {
		return nil, errors.New("connection failed")
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return nil, fmt.Errorf("response status %d", res.StatusCode)
	}
	return io.ReadAll(io.LimitReader(res.Body, 512<<10))
}

func send(ctx context.Context, c Config, channel, message string) error {
	var err error
	switch channel {
	case "ntfy":
		_, err = request(ctx, c.Ntfy, message, "text/plain; charset=utf-8", c.NtfyToken)
	case "webhook":
		raw, _ := json.Marshal(map[string]string{"title": "Subora", "message": message})
		_, err = request(ctx, c.Webhook, string(raw), "application/json", "")
	case "pushover":
		if c.PushUser == "" || c.PushToken == "" {
			return errInput
		}
		v := url.Values{"token": {c.PushToken}, "user": {c.PushUser}, "message": {message}}
		_, err = request(ctx, "https://api.pushover.net/1/messages.json", v.Encode(), "application/x-www-form-urlencoded", "")
	default:
		return errInput
	}
	return err
}

func (a *App) testChannel(r *http.Request, c Config) error {
	return send(r.Context(), c, field(r, "channel"), choose(c.Language, "Subora · Test notification", "Subora · Testbenachrichtigung"))
}

func parseRates(raw []byte) (billing.Rates, string, error) {
	var envelope struct {
		Day struct {
			Time  string `xml:"time,attr"`
			Rates []struct {
				Code string `xml:"currency,attr"`
				Rate string `xml:"rate,attr"`
			} `xml:"Cube"`
		} `xml:"Cube>Cube"`
	}
	if xml.Unmarshal(raw, &envelope) != nil || !billing.Day(envelope.Day.Time).Valid() || len(envelope.Day.Rates) == 0 {
		return nil, "", errInput
	}
	rates := billing.Rates{"EUR": 1e8}
	for _, row := range envelope.Day.Rates {
		v, err := rate(row.Rate)
		if err != nil || !billing.Currency(row.Code) {
			return nil, "", errInput
		}
		rates[row.Code] = v
	}
	return rates, envelope.Day.Time, nil
}

func (a *App) syncRemote(ctx context.Context, name string) error {
	var rates billing.Rates
	var day, latest string
	if name == "rates" {
		raw, err := request(ctx, "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", "", "", "")
		if err != nil {
			return err
		}
		rates, day, err = parseRates(raw)
		if err != nil {
			return err
		}
	} else {
		raw, err := request(ctx, "https://api.github.com/repos/ranitzky/subora/releases/latest", "", "", "")
		if err != nil {
			return err
		}
		var info struct {
			Tag string `json:"tag_name"`
		}
		if json.Unmarshal(raw, &info) != nil || len(info.Tag) > 64 || info.Tag == "" {
			return errInput
		}
		latest = info.Tag
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	c, _, err := settings(a.db)
	if err != nil {
		return err
	}
	if name == "rates" && c.AutoRates {
		c.Rates = rates
		c.RateDate = day
	}
	if name == "updates" && c.Updates {
		c.Latest = latest
	}
	return saveConfig(a.db, c)
}

func icsText(text string) string {
	return strings.NewReplacer("\\", "\\\\", "\n", "\\n", "\r", "", ",", "\\,", ";", "\\;").Replace(text)
}

func (a *App) calendarFeed(w http.ResponseWriter, c Config) error {
	subs, err := loadSubscriptions(a.db)
	if err != nil {
		return err
	}
	now := a.now()
	today := billing.Date(c.now(now))
	end := today.Month(13)
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	line := func(s string) {
		width := 0
		for _, r := range s {
			n := len(string(r))
			if width+n > 75 {
				io.WriteString(w, "\r\n ")
				width = 1
			}
			fmt.Fprintf(w, "%c", r)
			width += n
		}
		io.WriteString(w, "\r\n")
	}
	line("BEGIN:VCALENDAR")
	line("VERSION:2.0")
	line("PRODID:-//Subora//Subscriptions//EN")
	for _, s := range subs {
		s.Occurrences(today, end, func(d billing.Day, n int64) bool {
			date := strings.ReplaceAll(string(d), "-", "")
			title := s.Name
			if c.Amounts {
				title += " · " + billing.Decimal(n) + " " + s.Currency
			}
			line("BEGIN:VEVENT")
			line("UID:" + s.ID + "-" + date + "@subora")
			line("DTSTAMP:" + now.UTC().Format("20060102T150405Z"))
			line("DTSTART;VALUE=DATE:" + date)
			line("SUMMARY:" + icsText(title))
			line("END:VEVENT")
			return true
		})
	}
	line("END:VCALENDAR")
	return nil
}
