package app

import (
	"bytes"
	"database/sql"
	"fmt"
	"html/template"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/ranitzky/subora/internal/billing"
	"github.com/ranitzky/subora/web"
)

type option struct{ Key, Text, Icon string }
type item struct {
	billing.Subscription
	Status, Badge, Logo, Initial, Manage string
	Next                                 billing.Day
	Due, Average, Current, Regular       int64
	Missing                              bool
	Discounted                           bool
}

type group struct {
	Name         string
	Unassigned   bool
	Sum          int64
	Start, Share int
}

type cell struct {
	Day     billing.Day
	Current bool
	Events  []item
}

type payment struct {
	Day   billing.Day
	Cents int64
}

type schedulePreview struct {
	Next billing.Day
	Past int
}

func (a *App) previewSchedule(w http.ResponseWriter, r *http.Request, c Config) error {
	today := billing.Date(c.now(a.now()))
	s := billing.Subscription{Created: today}
	id := field(r, "id")
	if id != "" {
		var err error
		s, err = getSub(a.db, id)
		if err != nil {
			return err
		}
	}
	var preview schedulePreview
	if err := readSchedule(r, &s, today, id == ""); err == nil {
		preview.Next = s.Next(today)
		s.Occurrences(billing.HistoryStart(today), today, func(billing.Day, int64) bool {
			preview.Past++
			return true
		})
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	tmpl := a.views[c.Language]
	if tmpl == nil {
		tmpl = a.views["en"]
	}
	return tmpl.ExecuteTemplate(w, "schedule-preview", preview)
}

type view struct {
	Config
	Path, Screen, Title, CSRF, Version, Base, Panel, Back, Edit, NextPage, PrevPage string
	Secure, Encrypted, Year, Update                                                 bool
	Today, MinStart, HistoryStart, OverrideNext, DefaultEnd                         billing.Day
	PeriodMinStart, PeriodMaxEnd, DefaultPeriodFrom, DefaultPeriodUntil             billing.Day
	DefaultPeriodEvery                                                              int
	DefaultPeriodUnit                                                               string
	DefaultPeriodShift                                                              bool
	Query                                                                           url.Values
	Languages, Nav, Sections, Sorts                                                 []option
	Devices                                                                         []device
	CSV                                                                             csvPreview
	Statuses, Cycles, Units, Accents, Week                                          []string
	Rows, Upcoming, Top                                                             []item
	Focus                                                                           item
	ActivePeriod                                                                    *billing.Period
	UpcomingPeriods, PastPeriods                                                    []billing.Period
	History                                                                         []payment
	HistoryTotal                                                                    int64
	Schedule                                                                        schedulePreview
	Total, Remaining, Expected, Maximum                                             int64
	Categories, Payments, Trend                                                     []group
	Missing                                                                         []string
	Active, PaidTrials, Paying, Count, Matches                                      int
	Alerts                                                                          []notice
	Month, Prev, Next, MonthTitle                                                   string
	Days                                                                            []cell
}

func choose(lang, en, de string) string {
	if lang == "de" {
		return de
	}
	return en
}

var monthKeys = []string{
	"january", "february", "march", "april", "may", "june",
	"july", "august", "september", "october", "november", "december",
}
var weekdayKeys = []string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
var columnKeys = map[string]string{
	"name":     "name",
	"amount":   "amount",
	"currency": "currency",
	"next":     "nextPayment",
	"every":    "every",
	"unit":     "interval",
	"plan":     "plan",
	"category": "category",
	"method":   "paymentMethod",
	"since":    "startDate",
	"link":     "link",
	"notes":    "notes",
	"reminder": "reminders",
	"status":   "status",
	"end":      "endDate",
}

func monthName(lang string, t time.Time) string {
	return translate(lang, monthKeys[int(t.Month())-1])
}

func monthShort(lang string, t time.Time) string {
	r := []rune(monthName(lang, t))
	return string(r[:min(3, len(r))])
}

func dateLabel(lang string, d billing.Day) string {
	if d == "" {
		return "—"
	}
	t := d.Time()
	return choose(lang, t.Format("Jan 2, 2006"), t.Format("02.01.2006"))
}

func money(lang string, n int64, currency string) string {
	v := billing.Decimal(n)
	symbol := map[string]string{"EUR": "€", "GBP": "£", "USD": "$"}[currency]
	if lang == "de" {
		v = strings.Replace(v, ".", ",", 1)
		if symbol != "" {
			return v + " " + symbol
		}
	}
	if symbol != "" {
		return symbol + v
	}
	return v + " " + currency
}

func templates() (map[string]*template.Template, error) {
	result := map[string]*template.Template{}
	for lang := range locales {
		tr := func(key string) string { return translate(lang, key) }
		funcs := template.FuncMap{
			"t": tr, "list": func(s ...string) []string { return s },
			"col": func(name string) string {
				if key, ok := columnKeys[name]; ok {
					return key
				}
				return name
			},
			"money": func(n int64, c string) string { return money(lang, n, c) },
			"decimal": func(n int64) string {
				return choose(lang, billing.Decimal(n), strings.Replace(billing.Decimal(n), ".", ",", 1))
			},
			"date": func(d billing.Day) string { return dateLabel(lang, d) },
			"short": func(d billing.Day) string {
				if d == "" {
					return "—"
				}
				t := d.Time()
				return choose(lang, fmt.Sprintf("%s %d", monthShort(lang, t), t.Day()), fmt.Sprintf("%d. %s", t.Day(), monthShort(lang, t)))
			},
			"day": func(d billing.Day) int { return d.Time().Day() },
			"rate": func(n int64) string {
				return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%d.%08d", n/1e8, n%1e8), "0"), ".")
			},
			"cycle": cycleKey, "interval": func(s billing.Subscription) string {
				key := cycleKey(s)
				if key == "custom" {
					return fmt.Sprintf("%s %d %s", tr("every"), s.Every, tr(s.Unit+"s"))
				}
				return tr(key)
			},
			"join": strings.Join, "neg": func(n int) int { return -n },
		}
		tmpl, err := template.New("main").Funcs(funcs).ParseFS(web.Files, "templates/*.html")
		if err != nil {
			return nil, err
		}
		result[lang] = tmpl
	}
	return result, nil
}

func (a *App) newView(r *http.Request, c Config, stamp, screen string, secure bool) view {
	today := billing.Date(c.now(a.now()))
	v := view{Config: c, Path: r.URL.Path, Query: r.URL.Query(), Screen: screen, Secure: secure, CSRF: stamp, Today: today, MinStart: earliestStart(today), HistoryStart: billing.HistoryStart(today), Version: Version, Update: c.Updates && c.Latest != "" && c.Latest != Version}
	v.Languages = languageOptions
	v.Nav = []option{
		{"/", "overview", "layout-dashboard"},
		{"/subscriptions", "subscriptions", "layers"},
		{"/calendar", "calendar", "calendar-days"},
		{"/stats", "statistics", "chart-no-axes-column"},
	}
	v.Sections = []option{
		{"general", "general", "sliders-horizontal"},
		{"display", "appearance", "palette"},
		{"category", "categories", "tag"},
		{"method", "paymentMethods", "credit-card"},
		{"notifications", "notifications", "bell"},
		{"security", "security", "shield-check"},
		{"data", "dataBackups", "database"},
		{"about", "aboutSubora", "info"},
	}
	v.Sorts = []option{
		{"next", "nextPayment", ""},
		{"name", "name", ""},
		{"price", "price", ""},
	}
	v.Statuses = []string{"active", "trial", "free", "discounted", "paused", "cancelled", "ended"}
	v.Cycles = []string{"1-week", "1-month", "3-month", "6-month", "1-year", "custom"}
	v.Units = []string{"day", "week", "month", "year"}
	v.Accents = []string{"mint", "blue", "violet", "orange", "rose"}
	v.Week = make([]string, len(weekdayKeys))
	for i, key := range weekdayKeys {
		v.Week[i] = translate(c.Language, key)
	}
	for _, o := range v.Nav {
		if v.Path == o.Key {
			v.Title = o.Text
		}
	}
	v.Edit = v.Query.Get("edit")
	v.Panel = v.Query.Get("panel")
	v.Year = v.Path == "/" && v.Query.Get("period") == "year"
	q := r.URL.Query()
	q.Del("edit")
	q.Del("panel")
	q.Del("saved")
	v.Base = v.Path
	if len(q) > 0 {
		v.Base += "?" + q.Encode()
	}
	v.Back = v.Base
	return v
}

func (v view) URL(key, val string) string {
	u, _ := url.Parse(v.Base)
	q := u.Query()
	if val != "" {
		q.Set(key, val)
	} else {
		q.Del(key)
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func (v view) Return() string {
	if v.Panel != "" {
		return v.URL("panel", v.Panel) + "&saved=1"
	}
	return v.Base
}

func (v view) Section() string {
	for _, o := range v.Sections {
		if v.Panel == o.Key {
			return o.Text
		}
	}
	return "settings"
}

func (a *App) screen(w http.ResponseWriter, r *http.Request, stamp string, c Config, screen string, secure bool) error {
	v := a.newView(r, c, stamp, screen, secure)
	if screen == "setup" {
		v.Title = "setupTitle"
	}
	if screen == "app" {
		if v.Panel != "" && v.Panel != "settings" {
			v.Back = v.URL("panel", "settings")
		}
		if v.Panel == "security" {
			d, err := a.devices(r)
			if err != nil {
				return err
			}
			v.Devices = d
		}
		if v.Panel == "data" {
			_, err := os.Stat(a.keyPath())
			v.Encrypted = err == nil
		}
		subs, err := loadSubscriptions(a.db)
		if err != nil {
			return err
		}
		if err = v.populate(subs); err != nil {
			return err
		}
		if v.Path == "/" {
			v.Alerts, err = a.alerts(subs, c, c.now(a.now()))
			if err != nil {
				return err
			}
		}
	}
	return a.render(w, v)
}

func (a *App) render(w http.ResponseWriter, v view) error {
	tmpl := a.views[v.Language]
	if tmpl == nil {
		tmpl = a.views["en"]
	}
	var buf bytes.Buffer
	if err := tmpl.ExecuteTemplate(&buf, "page", v); err != nil {
		return fmt.Errorf("render: %w", err)
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, err := buf.WriteTo(w)
	return err
}

func (a *App) renderError(w http.ResponseWriter, r *http.Request, code int) {
	c, _, _ := settings(a.db)
	if !hasLocale(c.Language) {
		c = defaults(browserLanguage(r))
	}
	v := a.newView(r, c, "", "error", false)
	v.Title = strconv.Itoa(code)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(code)
	a.render(w, v)
}

var brands = map[string]string{
	// Streaming, Music, Media & Gaming
	"netflix":      "https://www.netflix.com/youraccount",
	"spotify":      "https://www.spotify.com/account/",
	"youtube":      "https://www.youtube.com/paid_memberships",
	"youtubemusic": "https://www.youtube.com/paid_memberships",
	"apple":        "https://account.apple.com/",
	"applemusic":   "https://account.apple.com/",
	"appletv":      "https://account.apple.com/",
	"paramount":    "",
	"hbo":          "",
	"crunchyroll":  "",
	"dazn":         "",
	"sky":          "",
	"wow":          "",
	"rtl":          "",
	"amazon":       "",
	"mubi":         "",
	"audible":      "",
	"deezer":       "",
	"tidal":        "",
	"soundcloud":   "",
	"pocketcasts":  "",
	"tripod":       "",
	"infuse":       "",
	"plex":         "",
	"jellyfin":     "",
	"twitch":       "",
	"patreon":      "",
	"kofi":         "",
	"playstation":  "",
	"steam":        "",
	"epicgames":    "",
	"ubisoft":      "",
	"humblebundle": "",
	"chess":        "",
	// AI, Dev & Hosting
	"claude":       "",
	"openai":       "",
	"gemini":       "",
	"perplexity":   "",
	"cursor":       "",
	"elevenlabs":   "",
	"github":       "https://github.com/settings/billing",
	"gitlab":       "",
	"jetbrains":    "",
	"vercel":       "",
	"cloudflare":   "",
	"hetzner":      "",
	"digitalocean": "",
	"supabase":     "",
	"ionos":        "",
	"namecheap":    "",
	// Productivity, Cloud, Work & Design
	"google":      "https://play.google.com/store/account/subscriptions",
	"googledrive": "https://play.google.com/store/account/subscriptions",
	"icloud":      "https://account.apple.com/",
	"dropbox":     "",
	"nextcloud":   "",
	"mega":        "",
	"backblaze":   "",
	"figma":       "",
	"notion":      "",
	"obsidian":    "",
	"todoist":     "",
	"ticktick":    "",
	"timepage":    "",
	"notboring":   "",
	"hp":          "",
	"evernote":    "",
	"trello":      "",
	"linear":      "",
	"jira":        "",
	"miro":        "",
	"zoom":        "",
	"discord":     "",
	"raycast":     "",
	"grammarly":   "",
	"deepl":       "",
	"shopify":     "",
	"wordpress":   "",
	"webflow":     "",
	"framer":      "",
	// Security, VPN, Email & Self-Hosting
	"onepassword":   "",
	"bitwarden":     "",
	"dashlane":      "",
	"proton":        "",
	"nordvpn":       "",
	"surfshark":     "",
	"mullvad":       "",
	"expressvpn":    "",
	"adguard":       "",
	"tailscale":     "",
	"tuta":          "",
	"posteo":        "",
	"homeassistant": "",
	"unraid":        "",
	// Learning, Fitness, News, Food & Mobility
	"duolingo":     "",
	"strava":       "",
	"peloton":      "",
	"headspace":    "",
	"komoot":       "",
	"hellofresh":   "",
	"uber":         "",
	"deutschebahn": "",
	"medium":       "",
	"substack":     "",
	"readly":       "",
	"kagi":         "",
	// Telecom, Finance & Social
	"telekom":    "",
	"vodafone":   "",
	"o2":         "",
	"paypal":     "",
	"stripe":     "",
	"visa":       "",
	"mastercard": "",
	"amex":       "",
	"wise":       "",
	"revolut":    "",
	"n26":        "",
	"klarna":     "",
	"reddit":     "",
	"telegram":   "",
	"whatsapp":   "",
}

var brandAliases = map[string]string{
	"1password":       "onepassword",
	"amazonprime":     "amazon",
	"americanexpress": "amex",
	"anthropic":       "claude",
	"bahn":            "deutschebahn",
	"bahncard":        "deutschebahn",
	"chatgpt":         "openai",
	"chessdotcom":     "chess",
	"deutschetelekom": "telekom",
	"googlegemini":    "gemini",
	"hbomax":          "hbo",
	"humble":          "humblebundle",
	"magentatv":       "telekom",
	"paramountplus":   "paramount",
	"primevideo":      "amazon",
	"psn":             "playstation",
	"psplus":          "playstation",
	"tutanota":        "tuta",
	"wowtv":           "wow",
}

func matchBrand(name string) (string, string) {
	tokens := strings.FieldsFunc(strings.ToLower(name), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
	lookup := func(key string) (string, string, bool) {
		if alias, ok := brandAliases[key]; ok {
			key = alias
		}
		link, ok := brands[key]
		return key, link, ok
	}
	for i := 0; i+1 < len(tokens); i++ {
		if key, link, ok := lookup(tokens[i] + tokens[i+1]); ok {
			return key, link
		}
	}
	for _, token := range tokens {
		if key, link, ok := lookup(token); ok {
			return key, link
		}
	}
	return "", ""
}

func entry(s billing.Subscription, today billing.Day) item {
	v := item{
		Subscription: s,
		Next:         s.Next(today),
		Status:       s.Status(today),
		Manage:       s.Link,
		Current:      s.PriceAt(today),
		Regular:      s.RegularPriceAt(today),
		Discounted:   s.InDiscount(today),
	}
	if v.Status != "active" {
		v.Badge = v.Status
	} else if v.Discounted {
		v.Badge = "discounted"
	}
	v.Due = s.PriceAt(max(today, v.Next))
	if logo, link := matchBrand(s.Name); logo != "" {
		v.Logo = logo
		if v.Manage == "" {
			v.Manage = link
		}
	}
	chars := []rune(strings.ToUpper(s.Name))
	v.Initial = string(chars[:min(2, len(chars))])
	return v
}

func groups(data map[string]int64) []group {
	var total int64
	var result []group
	for k, n := range data {
		g := group{Name: k, Sum: n}
		if k == "" {
			g.Unassigned = true
			g.Name = "Unassigned"
		}
		result = append(result, g)
		total += n
	}
	slices.SortFunc(result, func(a, b group) int {
		if a.Sum == b.Sum {
			return strings.Compare(a.Name, b.Name)
		}
		if a.Sum > b.Sum {
			return -1
		}
		return 1
	})
	var partial int64
	for i, g := range result {
		start := int(float64(partial) * 100 / float64(max(1, total)))
		partial += g.Sum
		result[i].Start = start
		result[i].Share = int(float64(partial)*100/float64(max(1, total))) - start
	}
	return result
}

func (v *view) populate(subs []billing.Subscription) error {
	today := v.Today
	start := today.Month(0)
	end := today.Month(1)
	from := start.Month(-11)
	v.Count = len(subs)
	v.Focus = item{Subscription: billing.Subscription{Currency: v.Currency, Since: today, Anchor: today, Every: 1, Unit: "month"}, Next: today}
	v.Schedule.Next = today
	rates := v.rates()
	categories := map[string]int64{}
	methods := map[string]int64{}
	trend := map[string]int64{}
	for _, s := range subs {
		row := entry(s, today)
		if s.ID == v.Edit {
			v.Focus = row
		}
		converted, ok := rates.Convert(row.Current, s.Currency, v.Currency)
		row.Missing = !ok
		if !ok && !slices.Contains(v.Missing, s.Currency) {
			v.Missing = append(v.Missing, s.Currency)
		}
		if ok {
			row.Average = s.CurrentAverage(today, converted, v.Year)
		}
		if (row.Status == "active" || s.InPaidTrial(today)) && s.Since <= today {
			if row.Status == "active" {
				v.Active++
			} else {
				v.PaidTrials++
			}
			v.Paying++
			if ok {
				v.Total += row.Average
				categories[s.Category] += row.Average
				methods[s.Method] += row.Average
				v.Top = append(v.Top, row)
			}
		}
		if row.Next != "" {
			v.Upcoming = append(v.Upcoming, row)
		}
		if v.Path == "/subscriptions" && v.matches(row) {
			v.Rows = append(v.Rows, row)
		}
		if v.Path == "/" || v.Path == "/stats" {
			begin := start
			if v.Path == "/stats" {
				begin = from
			}
			s.Occurrences(begin, end, func(day billing.Day, n int64) bool {
				amount, ok := rates.Convert(n, s.Currency, v.Currency)
				if !ok {
					return true
				}
				if day >= start {
					v.Expected += amount
				}
				if day >= today {
					v.Remaining += amount
				}
				trend[string(day)[:7]] += amount
				return true
			})
		}
	}
	if v.Edit != "" && v.Edit != "new" && v.Focus.ID == "" {
		return sql.ErrNoRows
	}
	if v.Focus.ID != "" {
		s := v.Focus.Subscription
		v.Schedule.Next = v.Focus.Next
		if s.Trial <= today && v.Focus.Next != "" {
			defNext := s.DefaultNext(today)
			nextAfter := v.Focus.Next.Add(1)
			if v.Focus.Next != defNext || (s.Next(nextAfter) != "" && s.Next(nextAfter) != s.DefaultNext(nextAfter)) {
				v.OverrideNext = v.Focus.Next
			}
		}
		s.Occurrences(max(s.Since, v.HistoryStart), today.Add(1), func(day billing.Day, cents int64) bool {
			v.History = append(v.History, payment{Day: day, Cents: cents})
			v.HistoryTotal += cents
			if day < today {
				v.Schedule.Past++
			}
			return true
		})
		slices.Reverse(v.History)
		v.PeriodMinStart = max(s.Since, s.Trial)
		if s.End != "" {
			v.PeriodMaxEnd = s.End.Add(1)
		}
		for _, p := range s.Periods {
			switch {
			case p.From <= today && today < p.Until && s.Trial <= today && (s.End != "" && s.End >= today || s.End == "" && !s.Paused(today)):
				cp := p
				v.ActivePeriod = &cp
				v.UpcomingPeriods = append(v.UpcomingPeriods, p)
			case p.Until > today:
				v.UpcomingPeriods = append(v.UpcomingPeriods, p)
			case p.Until >= v.HistoryStart:
				v.PastPeriods = append(v.PastPeriods, p)
			}
		}
		slices.Reverse(v.PastPeriods)
		from := v.Focus.Next
		if from == "" {
			from = today
		}
		from = max(from, v.PeriodMinStart)
		for _, p := range s.Periods {
			if p.From <= from && from < p.Until {
				from = p.Until
			}
		}
		v.DefaultPeriodFrom = from
		v.DefaultPeriodEvery = 1
		v.DefaultPeriodUnit = "month"
		if s.Unit == "day" || s.Unit == "week" {
			v.DefaultPeriodEvery = s.Every
			v.DefaultPeriodUnit = s.Unit
		}
		v.DefaultPeriodUntil = v.DefaultPeriodFrom.AddPeriod(v.DefaultPeriodEvery, v.DefaultPeriodUnit)
		if v.PeriodMaxEnd != "" && v.DefaultPeriodUntil > v.PeriodMaxEnd {
			v.DefaultPeriodUntil = v.PeriodMaxEnd
		}
		v.DefaultPeriodShift = s.Unit == "year" || (s.Unit == "month" && s.Every > 1)
		if s.End == "" && v.Focus.Next != "" {
			next := v.Focus.Next
			if floor := max(today, s.Since); next <= floor {
				next = s.Next(floor.Add(1))
			}
			if next != "" {
				if end := next.Add(-1); end.Valid() {
					v.DefaultEnd = end
				}
			}
		}
	}
	v.Categories = groups(categories)
	v.Payments = groups(methods)
	v.sortRows()
	if v.Path == "/stats" {
		for i := range 12 {
			d := from.Month(i)
			n := trend[string(d)[:7]]
			v.Maximum = max(v.Maximum, n)
			v.Trend = append(v.Trend, group{Name: monthShort(v.Language, d.Time()), Sum: n})
		}
		v.Maximum = max(1, v.Maximum)
	}
	if v.Path == "/calendar" {
		v.calendar(subs)
	}
	return nil
}

func (v *view) sortRows() {
	byDate := func(a, b item) int {
		if a.Next == b.Next {
			return strings.Compare(a.Name, b.Name)
		}
		if a.Next == "" {
			return 1
		}
		if b.Next == "" {
			return -1
		}
		return strings.Compare(string(a.Next), string(b.Next))
	}
	byAmount := func(a, b item) int {
		if a.Missing != b.Missing {
			if a.Missing {
				return 1
			}
			return -1
		}
		if a.Average > b.Average {
			return -1
		}
		if a.Average < b.Average {
			return 1
		}
		return byDate(a, b)
	}
	slices.SortFunc(v.Upcoming, byDate)
	v.Upcoming = v.Upcoming[:min(7, len(v.Upcoming))]
	if v.Path == "/subscriptions" {
		less := byDate
		switch v.Query.Get("sort") {
		case "name":
			less = func(a, b item) int { return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)) }
		case "price":
			less = byAmount
		}
		slices.SortFunc(v.Rows, less)
		v.Matches = len(v.Rows)
		page := min(max(0, (v.Matches-1)/40), max(0, number(v.Query.Get("page"))))
		if page > 0 {
			v.PrevPage = v.URL("page", strconv.Itoa(page-1))
		}
		if (page+1)*40 < v.Matches {
			v.NextPage = v.URL("page", strconv.Itoa(page+1))
		}
		v.Rows = v.Rows[page*40 : min(v.Matches, (page+1)*40)]
	}
	if v.Path == "/stats" {
		slices.SortFunc(v.Top, byAmount)
		v.Top = v.Top[:min(5, len(v.Top))]
	}
}

func (v view) matches(row item) bool {
	q := v.Query
	status := q.Get("status")
	if status == "discounted" {
		if !row.Discounted {
			return false
		}
	} else if status == "" && row.Status == "ended" || status != "" && status != "all" && status != row.Status {
		return false
	}
	if cat := q.Get("category"); cat != "" && cat != row.Category {
		return false
	}
	if method := q.Get("method"); method != "" && method != row.Method {
		return false
	}
	return strings.Contains(strings.ToLower(row.Name+" "+row.Plan+" "+row.Notes), strings.ToLower(q.Get("q")))
}

func (v *view) calendar(subs []billing.Subscription) {
	minMonth := v.Today.Month(-11)
	start := billing.Day(v.Query.Get("month") + "-01")
	if !start.Valid() {
		start = v.Today.Month(0)
	}
	if start < minMonth {
		start = minMonth
	}
	v.Month = string(start)[:7]
	if start > minMonth {
		v.Prev = string(start.Month(-1))[:7]
	}
	v.Next = string(start.Month(1))[:7]
	v.MonthTitle = fmt.Sprintf("%s %d", monthName(v.Language, start.Time()), start.Time().Year())
	begin := start.Add(-((int(start.Time().Weekday()) + 6) % 7))
	end := start.Month(1)
	for day := begin; day < end || len(v.Days)%7 != 0; day = day.Add(1) {
		v.Days = append(v.Days, cell{Day: day, Current: day >= start && day < end})
	}
	for _, s := range subs {
		row := entry(s, v.Today)
		s.Occurrences(start, end, func(day billing.Day, n int64) bool {
			i := begin.Until(day)
			row.Due = n
			row.Next = day
			v.Days[i].Events = append(v.Days[i].Events, row)
			return true
		})
	}
}
