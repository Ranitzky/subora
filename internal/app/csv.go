package app

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ranitzky/subora/internal/billing"
)

var columns = []string{"name", "amount", "currency", "next", "every", "unit", "plan", "category", "method", "since", "link", "notes", "reminder", "status", "end"}
var aliases = [][]string{
	{"service", "dienst", "servicename", "subscription", "abo"},
	{"betrag", "price", "preis", "cost"},
	{"währung", "currencycode"},
	{"nächstezahlung", "nextpayment", "nextbillingdate", "date", "datum"},
	{"anzahl", "intervalcount"},
	{"interval", "cycle", "intervall", "billingcycle"},
	{"tarif"},
	{"kategorie"},
	{"paymentmethod", "zahlungsart"},
	{"start", "startdate", "beginn"},
	{"url"},
	{"notizen"},
	{"erinnerung"},
	{"state"},
	{"ende"},
}

type csvLine struct {
	Number              int
	Name, Amount, State string
	Sub                 billing.Subscription
}

type csvPreview struct {
	Raw             string
	Header, Columns []string
	Mapping         []int
	Lines           []csvLine
	Count           int
	Stamp           string
}

func (a *App) exportCSV(w http.ResponseWriter, sample bool) error {
	c, _, err := settings(a.db)
	if err != nil {
		return err
	}
	today := billing.Date(c.now(a.now()))
	subs, err := loadSubscriptions(a.db)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", "attachment; filename=subora.csv")
	out := csv.NewWriter(w)
	out.Write(columns)
	if sample {
		out.Write([]string{"Netflix", "12.99", c.Currency, string(today), "1", "month", "Standard", "Streaming", "", string(today), "", "", "", "active", ""})
	} else {
		for _, s := range subs {
			next := s.Next(today)
			if next == "" {
				next = s.Anchor
			}
			amount := s.RegularPriceAt(today)
			status := s.Status(today)
			if status != "free" && !s.InDiscount(today) {
				amount = s.PriceAt(today)
			}
			row := []string{s.Name, billing.Decimal(amount), s.Currency, string(next), strconv.Itoa(s.Every), s.Unit, s.Plan, s.Category, s.Method, string(s.Since), s.Link, s.Notes, s.Reminder, status, string(s.End)}
			for i, v := range row {
				if strings.HasPrefix(v, "'") || strings.ContainsAny(firstChar(v), "=+-@\r\t\n") {
					row[i] = "'" + v
				}
			}
			if err = out.Write(row); err != nil {
				return err
			}
		}
	}
	out.Flush()
	return out.Error()
}

func firstChar(v string) string { return v[:min(len(v), 1)] }
func csvDate(s string) billing.Day {
	for _, layout := range []string{"2006-01-02", "02.01.2006", "02/01/2006"} {
		if t, e := time.Parse(layout, s); e == nil {
			return billing.Date(t)
		}
	}
	return ""
}

func parseCSV(raw []byte, form map[string][]string, c Config, today billing.Day, subs []billing.Subscription) (csvPreview, error) {
	var p csvPreview
	if len(raw) > 1024*1024 {
		return p, errInput
	}
	p.Raw = base64.StdEncoding.EncodeToString(raw)
	p.Columns = columns
	raw = bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})
	rd := csv.NewReader(bytes.NewReader(raw))
	first, _, _ := bytes.Cut(raw, []byte("\n"))
	if bytes.Count(first, []byte(";")) > bytes.Count(first, []byte(",")) {
		rd.Comma = ';'
	}
	header, err := rd.Read()
	if err != nil || len(header) < 2 || len(header) > 100 {
		return p, errInput
	}
	p.Header = header
	norm := strings.NewReplacer("_", "", " ", "", "-", "")
	for i, name := range columns {
		idx := -1
		if key := form["map-"+name]; len(key) > 0 {
			idx = number(key[0])
		} else {
			for j, h := range header {
				col := norm.Replace(strings.ToLower(h))
				if col == name || slices.Contains(aliases[i], col) {
					idx = j
					break
				}
			}
		}
		p.Mapping = append(p.Mapping, idx)
	}
	p.Stamp = digest(p.Raw + fmt.Sprint(p.Mapping))
	seen := map[string]bool{}
	mark := func(s billing.Subscription) string { return strings.ToLower(s.Name + "\000" + s.Plan) }
	for _, s := range subs {
		seen[mark(s)] = true
	}
	for i := 2; ; i++ {
		row, err := rd.Read()
		if err == io.EOF {
			break
		}
		if err != nil || i > 5001 {
			return p, errInput
		}
		get := func(k int) string {
			j := p.Mapping[k]
			if j < 0 || j >= len(row) {
				return ""
			}
			return strings.TrimPrefix(strings.TrimSpace(row[j]), "'")
		}
		s := billing.Subscription{ID: token(), Name: get(0), Currency: strings.ToUpper(get(2)), Every: 1, Unit: "month", Plan: get(6), Category: get(7), Method: get(8), Created: today, Link: get(10), Notes: get(11), Reminder: get(12)}
		if s.Currency == "" {
			s.Currency = c.Currency
		}
		switch strings.ToLower(get(5)) {
		case "day", "daily", "täglich":
			s.Unit = "day"
		case "week", "weekly", "wöchentlich":
			s.Unit = "week"
		case "", "month", "monthly", "monatlich":
		case "quarterly", "vierteljährlich":
			s.Every = 3
		case "year", "yearly", "annual", "jährlich":
			s.Unit = "year"
		default:
			s.Unit = ""
		}
		if get(4) != "" {
			s.Every = number(get(4))
		}
		nextRaw, sinceRaw := get(3), get(9)
		nextDate, sinceDate := csvDate(nextRaw), csvDate(sinceRaw)
		badDate := (nextRaw != "" && nextDate == "") || (sinceRaw != "" && sinceDate == "") || (nextDate == "" && sinceDate == "") || (sinceDate != "" && nextDate != "" && sinceDate > nextDate)
		if !badDate {
			if sinceDate != "" && nextDate == "" {
				s.Since, s.Anchor, s.First = sinceDate, sinceDate, sinceDate
			} else if sinceDate == "" {
				s.Anchor = nextDate
				s.Since = min(today, nextDate)
				s.First = max(today, nextDate)
			} else {
				s.Since, s.Anchor, s.First = sinceDate, sinceDate, sinceDate
				if s.Unit != "" && s.Every >= 1 && nextDate != sinceDate && nextDate != s.DefaultNext(today) {
					if sinceDate < today && nextDate >= today {
						s.SetSchedule(today, nextDate, s.Unit, s.Every)
					} else if sinceDate < today {
						s.Anchor = nextDate
					} else {
						s.Anchor, s.First = nextDate, max(today, nextDate)
					}
				}
			}
		}
		switch strings.ToLower(get(13)) {
		case "", "active":
		case "trial":
			s.History = nil
			if nextDate != "" {
				s.Trial, s.Anchor, s.First = nextDate, nextDate, nextDate
			} else {
				s.Trial = s.Anchor
			}
		case "paused":
			s.Stop(today, "")
		case "free":
			until := nextDate
			if until <= today {
				until = s.Next(today.Add(1))
			}
			if until > today {
				s.Periods = []billing.Period{{From: today, Until: until}}
			} else {
				s.Stop(today, "")
			}
		case "cancelled", "ended":
			s.Stop(today, csvDate(get(14)))
			if s.End == "" {
				s.Unit = ""
			}
		default:
			s.Unit = ""
		}
		n, priceErr := billing.Money(get(1))
		s.Price(billing.Price{From: s.Since, Cents: n})
		state := "ready"
		if badDate || !s.Valid() || priceErr != nil {
			state = "invalid"
		} else if seen[mark(s)] {
			state = "duplicate"
		} else {
			seen[mark(s)] = true
			p.Count++
		}
		p.Lines = append(p.Lines, csvLine{i, s.Name, get(1), state, s})
	}
	if len(p.Lines) == 0 {
		return p, errInput
	}
	return p, nil
}

func (a *App) importCSV(w http.ResponseWriter, r *http.Request, c Config, csrf string, secure bool) error {
	var raw []byte
	var err error
	if encoded := field(r, "raw"); encoded != "" {
		raw, err = base64.StdEncoding.DecodeString(encoded)
	} else {
		f, _, e := r.FormFile("csv")
		if e != nil {
			return errInput
		}
		defer f.Close()
		raw, err = io.ReadAll(io.LimitReader(f, 1024*1024+1))
	}
	if err != nil {
		return errInput
	}
	subs, err := loadSubscriptions(a.db)
	if err != nil {
		return err
	}
	p, err := parseCSV(raw, r.PostForm, c, billing.Date(c.now(a.now())), subs)
	if err != nil {
		return err
	}
	if field(r, "confirm") != p.Stamp {
		v := a.newView(r, c, csrf, "import", secure)
		v.CSV = p
		return a.render(w, v)
	}
	err = transaction(a.db, func(tx *sql.Tx) error {
		for _, row := range p.Lines {
			if row.State != "ready" {
				continue
			}
			s := row.Sub
			if s.Category != "" && !slices.Contains(c.Categories, s.Category) {
				c.Categories = append(c.Categories, s.Category)
			}
			if s.Method != "" && !slices.Contains(c.Methods, s.Method) {
				c.Methods = append(c.Methods, s.Method)
			}
			if err := saveSub(tx, s); err != nil {
				return err
			}
		}
		if !c.valid() {
			return errInput
		}
		return saveConfig(tx, c)
	})
	if err == nil {
		redirect(w, r, "/subscriptions")
	}
	return err
}
