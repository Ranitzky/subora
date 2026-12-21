// Package billing models civil dates independently of the server's time zone.
package billing

import (
	"fmt"
	"math/big"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

type Day string

func Date(t time.Time) Day     { return Day(t.Format(time.DateOnly)) }
func (d Day) Time() time.Time  { t, _ := time.Parse(time.DateOnly, string(d)); return t }
func (d Day) Valid() bool      { return d >= "1900-01-01" && d <= "2200-12-31" && Date(d.Time()) == d }
func (d Day) Add(days int) Day { return Date(d.Time().AddDate(0, 0, days)) }
func (d Day) AddPeriod(n int, unit string) Day {
	t := d.Time()
	switch unit {
	case "day":
		return Date(t.AddDate(0, 0, n))
	case "week":
		return Date(t.AddDate(0, 0, n*7))
	case "year":
		n *= 12
		fallthrough
	default:
		m := t.Month() + time.Month(n)
		last := time.Date(t.Year(), m+1, 0, 0, 0, 0, 0, time.UTC)
		return Date(last.AddDate(0, 0, min(0, t.Day()-last.Day())))
	}
}
func (d Day) Month(delta int) Day {
	t := d.Time()
	return Date(time.Date(t.Year(), t.Month()+time.Month(delta), 1, 0, 0, 0, 0, time.UTC))
}

func (d Day) Until(other Day) int { return int((other.Time().Unix() - d.Time().Unix()) / 86400) }

type Price struct {
	From  Day
	Cents int64
}

type Pause struct{ From, Until Day }

// Schedule preserves the interval and due date used before an edit.
type Schedule struct {
	Until, Anchor, First Day
	Unit                 string
	Every                int
}

type Subscription struct {
	ID, Name, Plan, Category, Method, Notes, Link, Icon string
	Currency, Unit                                      string
	Every                                               int
	Anchor, Since, Created, Trial, End                  Day
	First                                               Day
	TrialCents                                          int64 `json:",omitempty"`
	TrialOnce, TrialTransition                          bool  `json:",omitempty"`
	History                                             []Schedule
	Prices                                              []Price
	Pauses                                              []Pause
	Reminder                                            string
}

var currency = regexp.MustCompile(`^[A-Z]{3}$`)
var decimal = regexp.MustCompile(`^[0-9]{1,10}([.,][0-9]{1,2})?$`)

func Currency(code string) bool { return currency.MatchString(code) }
func Money(text string) (int64, error) {
	text = strings.TrimSpace(text)
	if !decimal.MatchString(text) {
		return 0, fmt.Errorf("invalid amount")
	}
	parts := strings.Split(strings.ReplaceAll(text, ",", "."), ".")
	n, _ := strconv.ParseInt(parts[0], 10, 64)
	var frac int64
	if len(parts) > 1 {
		frac, _ = strconv.ParseInt((parts[1] + "0")[:2], 10, 64)
	}
	return n*100 + frac, nil
}

func Decimal(n int64) string { return fmt.Sprintf("%d.%02d", n/100, n%100) }
func Leads(s string) ([]int, bool) {
	var days []int
	if s == "off" {
		return days, true
	}
	for _, part := range strings.Split(s, ",") {
		n, err := strconv.Atoi(strings.TrimSpace(part))
		if err != nil || n < 0 || n > 365 || len(days) >= 12 {
			return nil, false
		}
		if !slices.Contains(days, n) {
			days = append(days, n)
		}
	}
	return days, true
}

func (s Subscription) Valid() bool {
	if strings.TrimSpace(s.Name) == "" || len(s.Name) > 200 || len(s.Plan) > 200 || len(s.Notes) > 8192 || len(s.Link) > 2048 || len(s.Method) > 150 || len(s.Category) > 150 || !Currency(s.Currency) || s.Every < 1 || s.Every > 365 || !slices.Contains([]string{"day", "week", "month", "year"}, s.Unit) {
		return false
	}
	if s.Link != "" {
		u, err := url.Parse(s.Link)
		if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") {
			return false
		}
	}
	if !s.Anchor.Valid() || !s.Since.Valid() || !s.Created.Valid() || s.Trial != "" && !s.Trial.Valid() || s.End != "" && !s.End.Valid() || s.First != "" && !s.First.Valid() {
		return false
	}
	if s.TrialTransition && (!s.PaidTrial() || s.TrialOnce) {
		return false
	}
	if s.TrialCents < 0 || s.TrialCents > 999999999999 || s.Trial == "" && (s.TrialCents > 0 || s.TrialOnce) || s.TrialCents == 0 && s.TrialOnce || s.PaidTrial() && s.Trial <= s.Since {
		return false
	}
	var until Day
	for _, old := range s.History {
		if !old.Until.Valid() || old.Until <= until || !old.Anchor.Valid() || old.First != "" && !old.First.Valid() || old.Every < 1 || old.Every > 365 || !slices.Contains([]string{"day", "week", "month", "year"}, old.Unit) {
			return false
		}
		until = old.Until
	}
	if _, ok := Leads(s.Reminder); s.Reminder != "" && !ok {
		return false
	}
	if len(s.Prices) == 0 || s.Prices[0].From > s.Since {
		return false
	}
	for i, p := range s.Prices {
		if !p.From.Valid() || p.Cents < 0 || p.Cents > 999999999999 || i > 0 && p.From <= s.Prices[i-1].From {
			return false
		}
	}
	for _, p := range s.Pauses {
		if !p.From.Valid() || p.Until != "" && (!p.Until.Valid() || p.Until < p.From) {
			return false
		}
	}
	return true
}

// HistoryStart returns the earliest date included in the 12-month lookback window.
func HistoryStart(today Day) Day { return today.AddPeriod(-1, "year") }

func (s Subscription) defaultAnchor() Day {
	if s.Trial != "" && (!s.PaidTrial() || s.TrialOnce) {
		return s.Trial
	}
	return s.Since
}

// DefaultNext returns the next occurrence on or after today if scheduled directly from Since.
func (s Subscription) DefaultNext(today Day) Day {
	s.Anchor = s.defaultAnchor()
	s.First, s.Created, s.History = s.Anchor, s.Since, nil
	return s.Next(today)
}

// SetSince moves the start date and collapses any earlier price entries onto the price active at the new start.
func (s *Subscription) SetSince(since Day) {
	if s.Since == since {
		return
	}
	s.Since = since
	if len(s.Prices) == 0 {
		return
	}
	if since < s.Prices[0].From {
		s.Prices[0].From = since
		return
	}
	atStart := s.RegularPriceAt(since)
	kept := []Price{{From: since, Cents: atStart}}
	for _, p := range s.Prices {
		if p.From > since {
			kept = append(kept, p)
		}
	}
	s.Prices = kept
}

// SetSchedule keeps estimates before the edit day and honours an explicitly
// selected next payment even when it is more than one interval in the future.
func (s *Subscription) SetSchedule(today, anchor Day, unit string, every int) {
	if s.Anchor != "" && unit == s.Unit && every == s.Every && (anchor == s.Next(today) || anchor == s.Anchor) {
		return
	}
	s.ChangeSchedule(today, anchor, unit, every)
}

// ResetSchedule restores the default cadence while keeping earlier occurrences.
func (s *Subscription) ResetSchedule(today Day, unit string, every int) {
	anchor := s.defaultAnchor()
	defaultCadence := anchor == s.Anchor
	if s.TrialTransition && s.Trial <= today {
		anchor = s.Trial
		defaultCadence = defaultCadence || anchor == s.Anchor
	}
	if defaultCadence && unit == s.Unit && every == s.Every && s.Next(today) == s.DefaultNext(today) {
		return
	}
	s.ChangeSchedule(today, anchor, unit, every)
}

// ChangeSchedule starts a new cadence even if its first due date matches the old one.
func (s *Subscription) ChangeSchedule(today, anchor Day, unit string, every int) {
	if s.Anchor != "" && (len(s.History) == 0 || s.History[len(s.History)-1].Until < today) {
		s.History = append(s.History, Schedule{today, s.Anchor, s.First, s.Unit, s.Every})
	}
	s.Anchor, s.Unit, s.Every = anchor, unit, every
	s.First = max(today, anchor)
}

func (s Subscription) PaidTrial() bool {
	return s.Trial != "" && s.TrialCents > 0
}

func (s Subscription) InPaidTrial(today Day) bool {
	return s.PaidTrial() && s.Trial > today && s.End == "" && !s.Paused(today)
}

func (s Subscription) RegularPriceAt(d Day) int64 {
	if len(s.Prices) == 0 {
		return 0
	}
	for i := len(s.Prices) - 1; i >= 0; i-- {
		if s.Prices[i].From <= d {
			return s.Prices[i].Cents
		}
	}
	return s.Prices[0].Cents
}

func (s Subscription) PriceAt(d Day) int64 {
	if s.PaidTrial() && d < s.Trial {
		return s.TrialCents
	}
	return s.RegularPriceAt(d)
}

func (s *Subscription) Price(p Price) {
	i, found := slices.BinarySearchFunc(s.Prices, p.From, func(x Price, y Day) int { return strings.Compare(string(x.From), string(y)) })
	if found {
		s.Prices[i] = p
	} else {
		s.Prices = slices.Insert(s.Prices, i, p)
	}
}

// Keep the initial price so every date in the subscription has a price.
func (s *Subscription) RemovePrice(from Day) bool {
	for i, p := range s.Prices {
		if i > 0 && p.From == from {
			s.Prices = slices.Delete(s.Prices, i, i+1)
			return true
		}
	}
	return false
}

func (s Subscription) Status(today Day) string {
	if s.End != "" {
		if s.End < today {
			return "ended"
		}
		return "cancelled"
	}
	if s.Paused(today) {
		return "paused"
	}
	if s.Trial > today {
		return "trial"
	}
	return "active"
}

func (s Subscription) Paused(day Day) bool {
	for _, p := range s.Pauses {
		if p.From <= day && (p.Until == "" || p.Until > day) {
			return true
		}
	}
	return false
}

func (s *Subscription) Stop(today, end Day) {
	stop := today
	if end != "" {
		stop = min(stop, end.Add(1))
	}
	if !s.Paused(today) {
		s.Pauses = append(s.Pauses, Pause{From: stop})
	} else {
		for i, p := range s.Pauses {
			if p.Until == "" {
				s.Pauses[i].From = min(p.From, stop)
			}
		}
	}
	s.End = end
}

func (s *Subscription) Resume(today Day) {
	for i, p := range s.Pauses {
		if p.Until == "" {
			s.Pauses[i].Until = today
		}
	}
	s.End = ""
}

// Use the original day of month for every occurrence, even after a short month.
func (s Subscription) recurrence(start Day) (int, func(int) Day) {
	a := s.Anchor.Time()
	switch s.Unit {
	case "week", "day":
		step := s.Every
		if s.Unit == "week" {
			step *= 7
		}
		return s.Anchor.Until(start) / step, func(n int) Day { return Date(a.AddDate(0, 0, n*step)) }
	default:
		months := s.Every
		if s.Unit == "year" {
			months *= 12
		}
		b := start.Time()
		offset := 12*(b.Year()-a.Year()) + int(b.Month()-a.Month())
		return offset / months, func(n int) Day {
			m := a.Month() + time.Month(n*months)
			last := time.Date(a.Year(), m+1, 0, 0, 0, 0, 0, time.UTC)
			return Date(last.AddDate(0, 0, min(0, a.Day()-last.Day())))
		}
	}
}

// Occurrences visits the half-open date interval [start, end).
func (s Subscription) Occurrences(start, end Day, visit func(Day, int64) bool) {
	if s.End != "" {
		end = min(end, s.End.Add(1))
	}
	for _, p := range s.Pauses {
		if p.Until == "" {
			end = min(end, p.From)
		}
	}
	if s.PaidTrial() && s.TrialOnce {
		if d := s.Since; d >= start && d < end && d < s.Trial && !s.Paused(d) {
			if !visit(d, s.TrialCents) {
				return
			}
		}
		start = max(start, s.Since, s.Trial)
	} else if s.PaidTrial() {
		start = max(start, s.Since)
	} else {
		start = max(start, s.Since, s.Trial)
	}
	if start >= end {
		return
	}
	for _, previous := range s.History {
		if start >= previous.Until {
			continue
		}
		old := s
		old.Anchor, old.First, old.Every, old.Unit = previous.Anchor, previous.First, previous.Every, previous.Unit
		if !old.rangePayments(start, min(end, previous.Until), visit) {
			return
		}
		start = previous.Until
		if start >= end {
			return
		}
	}
	s.rangePayments(start, end, visit)
}

func (s Subscription) rangePayments(start, end Day, visit func(Day, int64) bool) bool {
	// During a recurring introductory offer, keep its original cadence up to the
	// conversion date, then begin the regular cadence on that date.
	if s.TrialTransition && s.Anchor < s.Trial && s.First <= s.Trial && end > s.Trial {
		if !s.scheduledPayments(start, s.Trial, visit) {
			return false
		}
		s.Anchor, s.First = s.Trial, s.Trial
		start = max(start, s.Trial)
	}
	return s.scheduledPayments(start, end, visit)
}

func (s Subscription) scheduledPayments(start, end Day, visit func(Day, int64) bool) bool {
	if start >= s.Created {
		start = max(start, s.First)
	}
	if start >= end {
		return true
	}
	i, at := s.recurrence(start)
	for ; ; i++ {
		d := at(i)
		if d >= end {
			return true
		}
		if d >= start && (d < s.Created || d >= s.First) && !s.Paused(d) && !visit(d, s.PriceAt(d)) {
			return false
		}
	}
}

func (s Subscription) Next(today Day) (day Day) {
	s.Occurrences(today, "9999-12-31", func(d Day, _ int64) bool { day = d; return false })
	return
}

// Rates contain units per EUR, scaled by 10^8. Round only after conversion.
type Rates map[string]int64

func (rates Rates) Convert(n int64, from, to string) (int64, bool) {
	if from == to {
		return n, true
	}
	a, b := rates[from], rates[to]
	if a <= 0 || b <= 0 {
		return 0, false
	}
	x := new(big.Int).Mul(big.NewInt(n), big.NewInt(b))
	x.Add(x, big.NewInt(a/2)).Quo(x, big.NewInt(a))
	if !x.IsInt64() || x.Int64() > 1e14 {
		return 0, false
	}
	return x.Int64(), true
}

func (s Subscription) Average(cents int64, yearly bool) int64 {
	multiplier := map[string]int64{"year": 1, "month": 12, "week": 52, "day": 365}[s.Unit]
	divisor := int64(s.Every)
	if !yearly {
		divisor *= 12
	}
	return (cents*multiplier + divisor/2) / divisor
}

func (s Subscription) CurrentAverage(today Day, cents int64, yearly bool) int64 {
	if s.InPaidTrial(today) && s.TrialOnce && s.Since < s.Trial {
		trial := Subscription{Every: max(1, s.Since.Until(s.Trial)), Unit: "day"}
		a, b := s.Since.Time(), s.Trial.Time()
		if months := 12*(b.Year()-a.Year()) + int(b.Month()-a.Month()); months > 0 && s.Since.AddPeriod(months, "month") == s.Trial {
			trial = Subscription{Every: months, Unit: "month"}
		} else if trial.Every%7 == 0 {
			trial = Subscription{Every: trial.Every / 7, Unit: "week"}
		}
		return trial.Average(cents, yearly)
	}
	return s.Average(cents, yearly)
}
