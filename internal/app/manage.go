package app

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ranitzky/subora/internal/billing"
)

func number(s string) int                      { n, _ := strconv.Atoi(s); return n }
func field(r *http.Request, key string) string { return strings.TrimSpace(r.PostFormValue(key)) }
func readGeneral(r *http.Request, c *Config) {
	c.Currency = strings.ToUpper(field(r, "currency"))
	c.Zone = field(r, "zone")
}

func (c Config) valid() bool {
	if c.Zone == "" || c.Zone == "Local" || len(c.Zone) > 100 {
		return false
	}
	if _, err := time.LoadLocation(c.Zone); err != nil {
		return false
	}
	if _, err := time.Parse("15:04", c.Clock); err != nil {
		return false
	}
	if _, ok := billing.Leads(c.Due); !ok {
		return false
	}
	if _, ok := billing.Leads(c.Trials); !ok {
		return false
	}
	for _, list := range [][]string{c.Methods, c.Categories} {
		if len(list) > 150 {
			return false
		}
		for i, s := range list {
			if len(s) > 150 || s == "" || slices.Contains(list[:i], s) {
				return false
			}
		}
	}
	for _, raw := range []string{c.Webhook, c.Ntfy} {
		if raw != "" && !validTarget(raw) {
			return false
		}
	}
	for _, rates := range []billing.Rates{c.Rates, c.Manual} {
		for k, v := range rates {
			if !billing.Currency(k) || v < 1 || v > 1e14 {
				return false
			}
		}
	}
	return billing.Currency(c.Currency) && (c.Language == "de" || c.Language == "en") && slices.Contains([]string{"light", "dark", "system"}, c.Theme) && slices.Contains([]string{"mint", "blue", "violet", "orange", "rose"}, c.Accent) && c.Retention >= 1 && c.Retention <= 365 && (c.Feed == "" || safeID.MatchString(c.Feed))
}

func rate(raw string) (int64, error) {
	if len(raw) > 18 || strings.Trim(raw, "0123456789.,") != "" {
		return 0, errInput
	}
	v, ok := new(big.Rat).SetString(strings.ReplaceAll(raw, ",", "."))
	if !ok {
		return 0, errInput
	}
	v.Mul(v, big.NewRat(1e8, 1))
	if !v.IsInt() || !v.Num().IsInt64() || v.Num().Int64() < 1 || v.Num().Int64() > 1e14 {
		return 0, errInput
	}
	return v.Num().Int64(), nil
}

func (a *App) preferences(r *http.Request, c *Config) error {
	switch field(r, "section") {
	case "general":
		readGeneral(r, c)
		c.AutoRates = field(r, "auto") == "1"
	case "display":
		c.Theme = field(r, "theme")
		c.Accent = field(r, "accent")
		c.Language = field(r, "language")
	case "rate":
		code := strings.ToUpper(field(r, "currency"))
		if !billing.Currency(code) || code == "EUR" {
			return errInput
		}
		if c.Manual == nil {
			c.Manual = billing.Rates{}
		}
		if field(r, "value") == "" {
			delete(c.Manual, code)
		} else {
			v, err := rate(field(r, "value"))
			if err != nil {
				return err
			}
			c.Manual[code] = v
		}
	case "category", "method":
		isCat := field(r, "section") == "category"
		list := &c.Methods
		if isCat {
			list = &c.Categories
		}
		old, value := field(r, "old"), field(r, "value")
		if field(r, "remove") == "1" {
			value = ""
		}
		if old == "" {
			*list = append(*list, value)
		} else {
			i := slices.Index(*list, old)
			if i < 0 {
				return errInput
			}
			if value == "" {
				*list = slices.Delete(*list, i, i+1)
			} else {
				(*list)[i] = value
			}
		}
		if !c.valid() {
			return errInput
		}
		return transaction(a.db, func(tx *sql.Tx) error {
			if old != "" {
				subs, err := loadSubscriptions(tx)
				if err != nil {
					return err
				}
				for _, s := range subs {
					prop := &s.Method
					if isCat {
						prop = &s.Category
					}
					if *prop == old {
						*prop = value
						if err = saveSub(tx, s); err != nil {
							return err
						}
					}
				}
			}
			return saveConfig(tx, *c)
		})
	case "notifications":
		c.Due = field(r, "due")
		c.Trials = field(r, "trials")
		c.Clock = field(r, "clock")
		// Never forward a retained token to a newly configured destination.
		if target := field(r, "ntfy"); target != "" && target != c.Ntfy || field(r, "ntfy-clear") == "1" {
			c.NtfyToken = ""
		}
		for key, p := range map[string]*string{"ntfy": &c.Ntfy, "bearer": &c.NtfyToken, "webhook": &c.Webhook, "user": &c.PushUser, "token": &c.PushToken} {
			if field(r, key+"-clear") == "1" {
				*p = ""
			} else if v := field(r, key); v != "" {
				*p = v
			}
		}
	case "feed":
		c.Amounts = field(r, "amounts") == "1"
		if field(r, "enabled") != "1" {
			c.Feed = ""
		} else if c.Feed == "" || field(r, "rotate") == "1" {
			c.Feed = token()
		}
	case "about":
		c.Updates = field(r, "updates") == "1"
		if !c.Updates {
			c.Latest = ""
		}
	case "data":
		c.Retention = number(field(r, "retention"))
		if !c.valid() {
			return errInput
		}
		if err := a.configureBackup(r.PostFormValue("pass"), field(r, "clear") == "1"); err != nil {
			return err
		}
	default:
		return errInput
	}
	if !c.valid() {
		return errInput
	}
	if _, err := a.db.Exec("DELETE FROM jobs WHERE name IN ('rates','updates') AND ? IN ('general','about')", field(r, "section")); err != nil {
		return err
	}
	return saveConfig(a.db, *c)
}

func iconBytes(reader io.Reader) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(reader, 1024*1024+1))
	if err != nil || len(raw) > 1024*1024 {
		return nil, errInput
	}
	info, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || info.Width > 1024 || info.Height > 1024 {
		return nil, errInput
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, errInput
	}
	var buf bytes.Buffer
	if err = png.Encode(&buf, img); err != nil || buf.Len() > 1024*1024 {
		return nil, errInput
	}
	return buf.Bytes(), nil
}

func (a *App) iconPath(key string) string { return filepath.Join(a.dir, "icons", key+".png") }
func (a *App) serveIcon(w http.ResponseWriter, r *http.Request) error {
	key := strings.TrimPrefix(r.URL.Path, "/icons/")
	if !safeID.MatchString(key) {
		return sql.ErrNoRows
	}
	w.Header().Set("Content-Type", "image/png")
	http.ServeFile(w, r, a.iconPath(key))
	return nil
}

func (a *App) edit(r *http.Request, c *Config) error {
	today := billing.Date(c.now(a.now()))
	id := field(r, "id")
	s := billing.Subscription{ID: token(), Since: today, Created: today}
	if id != "" {
		var err error
		s, err = getSub(a.db, id)
		if err != nil {
			return err
		}
	} else if field(r, "action") != "save" {
		return errInput
	}
	oldIcon := s.Icon
	switch field(r, "action") {
	case "remove-price":
		if !s.RemovePrice(billing.Day(field(r, "from"))) {
			return errInput
		}
	case "add-period":
		if err := readPeriod(&s, r); err != nil {
			return err
		}
	case "remove-period":
		if !s.RemovePeriod(billing.Day(field(r, "from"))) {
			return errInput
		}
	case "delete":
		_, err := a.db.Exec("DELETE FROM subscriptions WHERE id=?", id)
		if err == nil && s.Icon != "" {
			os.Remove(a.iconPath(s.Icon))
		}
		return err
	case "resume":
		s.Resume(today)
	case "pause":
		s.Stop(today, "")
	case "archive":
		s.Stop(today, today.Add(-1))
	case "cancel":
		end := billing.Day(field(r, "end"))
		if !end.Valid() {
			return errInput
		}
		s.Stop(today, end)
	case "save":
		if err := readSubscription(r, &s, c, today, id == ""); err != nil {
			return err
		}
		if err := a.readIcon(r, &s); err != nil {
			return err
		}
	default:
		return errInput
	}
	if err := saveSub(a.db, s); err != nil {
		if s.Icon != "" && oldIcon != s.Icon {
			os.Remove(a.iconPath(s.Icon))
		}
		return err
	}
	if oldIcon != "" && s.Icon != oldIcon {
		os.Remove(a.iconPath(oldIcon))
	}
	return nil
}

func readOffer(r *http.Request, prefix, endKey string, start billing.Day) (end billing.Day, cents int64, once bool, err error) {
	if raw := field(r, prefix+"_amount"); raw != "" {
		if cents, err = billing.Money(raw); err != nil {
			return "", 0, false, errInput
		}
	}
	end = billing.Day(field(r, endKey))
	if end == "" {
		n := number(field(r, prefix+"_every"))
		u := field(r, prefix+"_unit")
		if n < 1 || n > 365 || !slices.Contains([]string{"day", "week", "month", "year"}, u) {
			return "", 0, false, errInput
		}
		end = start.AddPeriod(n, u)
	}
	if !end.Valid() || end <= start {
		return "", 0, false, errInput
	}
	mode := field(r, prefix+"_mode")
	if cents > 0 && mode != "" && mode != "recurring" && mode != "once" {
		return "", 0, false, errInput
	}
	return end, cents, cents > 0 && mode == "once", nil
}

func readPeriod(s *billing.Subscription, r *http.Request) error {
	from := billing.Day(field(r, "period_from"))
	if !from.Valid() || from < s.Since || (s.Trial != "" && from < s.Trial) || (s.End != "" && from > s.End) {
		return errInput
	}
	until, cents, once, err := readOffer(r, "period", "period_until", from)
	if err != nil || (s.End != "" && until > s.End.Add(1)) {
		return errInput
	}
	p := billing.Period{
		From:  from,
		Until: until,
		Cents: cents,
		Once:  once,
		Shift: field(r, "period_shift") == "1",
	}
	if !s.AddPeriod(p) {
		return errInput
	}
	return nil
}

func cycleKey(s billing.Subscription) string {
	key := fmt.Sprintf("%d-%s", s.Every, s.Unit)
	if slices.Contains([]string{"1-week", "1-month", "3-month", "6-month", "1-year"}, key) {
		return key
	}
	return "custom"
}

func readSubscription(r *http.Request, s *billing.Subscription, c *Config, today billing.Day, creating bool) error {
	s.Name = field(r, "name")
	s.Plan = field(r, "plan")
	s.Category = field(r, "category")
	s.Method = field(r, "method")
	s.Link = field(r, "link")
	s.Notes = field(r, "notes")
	s.Reminder = field(r, "reminder")
	currency := strings.ToUpper(field(r, "currency"))
	if !creating && s.Currency != currency {
		return errInput
	}
	s.Currency = currency
	if s.Category != "" && !slices.Contains(c.Categories, s.Category) || s.Method != "" && !slices.Contains(c.Methods, s.Method) {
		return errInput
	}

	oldSince, oldPrice := s.Since, s.RegularPriceAt(today)
	if err := readSchedule(r, s, today, creating); err != nil {
		return err
	}
	cents, err := billing.Money(field(r, "amount"))
	if err != nil {
		return errInput
	}
	if creating {
		s.Price(billing.Price{From: s.Since, Cents: cents})
	} else {
		from := billing.Day(field(r, "effective"))
		switch {
		case from != "":
			if !from.Valid() || from < s.Since {
				return errInput
			}
			s.Price(billing.Price{From: from, Cents: cents})
		case s.Since != oldSince && cents == oldPrice:
			// Moving the start retains the price valid on the new date.
		case s.Trial > today && len(s.Prices) == 1:
			s.Prices[0].Cents = cents
		default:
			from = max(today, s.Since)
			if s.RegularPriceAt(from) != cents {
				s.Price(billing.Price{From: from, Cents: cents})
			}
		}
	}

	if !s.Valid() {
		return errInput
	}
	return nil
}

func earliestStart(today billing.Day) billing.Day { return today.AddPeriod(-5, "year") }

func readSchedule(r *http.Request, s *billing.Subscription, today billing.Day, creating bool) error {
	cycle := field(r, "cycle")
	var every int
	var unit string
	if cycle == "custom" {
		every = number(field(r, "every"))
		unit = field(r, "unit")
	} else {
		n, u, _ := strings.Cut(cycle, "-")
		every = number(n)
		unit = u
	}
	if every < 1 || every > 365 || !slices.Contains([]string{"day", "week", "month", "year"}, unit) {
		return errInput
	}

	start := billing.Day(field(r, "since"))
	if !start.Valid() {
		return errInput
	}
	if start < earliestStart(today) && (creating || start != s.Since) {
		return errInput
	}

	oldSince := s.Since
	if field(r, "trial") != "1" {
		wasTrial := s.Trial > today
		if wasTrial {
			s.Trial = ""
			s.TrialCents = 0
			s.TrialOnce, s.TrialTransition = false, false
		}
		override := billing.Day(field(r, "anchor"))
		if override != "" && (!override.Valid() || override < max(today, start)) {
			return errInput
		}

		if creating {
			s.Since = start
			s.Anchor, s.First, s.Unit, s.Every = start, start, unit, every
			if override != "" && override != s.DefaultNext(today) {
				if start < today {
					s.SetSchedule(today, override, unit, every)
				} else {
					s.Anchor, s.First = override, override
				}
			}
			return nil
		}

		s.SetSince(start)
		if override != "" {
			s.SetSchedule(today, override, unit, every)
			return nil
		}
		if wasTrial || (start != oldSince && len(s.History) == 0 && s.Anchor == oldSince) {
			s.Anchor, s.First, s.Unit, s.Every = start, start, unit, every
			return nil
		}
		s.ResetSchedule(today, unit, every)
		return nil
	}

	trialEnd, trialCents, once, err := readOffer(r, "trial", "trial_end", start)
	if err != nil || (!creating && trialEnd < today) {
		return errInput
	}
	recurring := trialCents > 0 && !once
	sameTrialPlan := !creating && start == oldSince && trialEnd == s.Trial &&
		unit == s.Unit && every == s.Every && once == s.TrialOnce && recurring == (s.PaidTrial() && !s.TrialOnce)

	s.SetSince(start)
	s.Trial, s.TrialCents, s.TrialOnce = trialEnd, trialCents, once
	if sameTrialPlan {
		return nil
	}
	s.TrialTransition = recurring
	anchor := trialEnd
	if recurring {
		anchor = start
	}
	if creating || (recurring && start != oldSince && len(s.History) == 0 && s.Anchor == oldSince) {
		s.Anchor, s.First, s.Unit, s.Every = anchor, anchor, unit, every
	} else if anchor != s.Anchor || unit != s.Unit || every != s.Every {
		s.ChangeSchedule(today, anchor, unit, every)
	}
	return nil
}

func (a *App) readIcon(r *http.Request, s *billing.Subscription) error {
	if field(r, "removeIcon") == "1" {
		s.Icon = ""
	}
	file, _, err := r.FormFile("icon")
	if err == nil {
		defer file.Close()
		raw, e := iconBytes(file)
		if e != nil {
			return e
		}
		s.Icon = token()
		if e = os.WriteFile(a.iconPath(s.Icon), raw, 0600); e != nil {
			return e
		}
	} else if !errors.Is(err, http.ErrMissingFile) && !errors.Is(err, http.ErrNotMultipart) {
		return errInput
	}
	return nil
}
