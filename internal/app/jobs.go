package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/ranitzky/subora/internal/billing"
)

type notice struct{ Key, Text, ID string }

func reminders(subs []billing.Subscription, c Config, now time.Time) []notice {
	today := billing.Date(now)
	var result []notice
	for _, s := range subs {
		if s.Reminder == "off" || s.End != "" || s.Paused(today) {
			continue
		}
		payments, _ := billing.Leads(c.Due)
		trials, _ := billing.Leads(c.Trials)
		if s.Reminder != "" {
			payments, _ = billing.Leads(s.Reminder)
			trials = payments
		}
		// Only the most recent elapsed lead is relevant after an outage.
		// Later lead times for the same payment still have distinct keys.
		horizon := -1
		for _, list := range [][]int{payments, trials} {
			if len(list) > 0 {
				horizon = max(horizon, slices.Max(list))
			}
		}
		if horizon < 0 {
			continue
		}
		var trialDue billing.Day
		if s.Trial != "" {
			trialDue = s.Next(s.Trial)
		}
		periodEnds := map[billing.Day]bool{}
		dueLead := func(d billing.Day, leads []int) int {
			lead := 366
			for _, n := range leads {
				at := d.Add(-n)
				if at < today || at == today && now.Format("15:04") >= c.Clock {
					lead = min(lead, n)
				}
			}
			return lead
		}
		periodEndLabel := func(free bool) string {
			if free {
				return choose(c.Language, "Free period ends", "Kostenloser Zeitraum endet")
			}
			return choose(c.Language, "Discounted period ends", "Rabattzeitraum endet")
		}
		endLeads := trials
		if len(endLeads) == 0 {
			endLeads = payments
		}
		for _, p := range s.Periods {
			if next, ok := s.PeriodAt(p.Until); ok && next.Cents == 0 {
				continue
			}
			if p.Until >= today && s.Next(p.Until) == p.Until {
				periodEnds[p.Until] = p.Cents == 0
				continue
			}
			if p.Until >= today && p.Until < today.Add(horizon+1) {
				if lead := dueLead(p.Until, endLeads); lead != 366 && (p.Until.Add(-lead) >= s.Created || p.From >= s.Created) {
					text := fmt.Sprintf("%s · %s · %s", s.Name, periodEndLabel(p.Cents == 0), dateLabel(c.Language, p.Until))
					key := fmt.Sprintf("%s/%s/%d", s.ID, p.Until, lead)
					result = append(result, notice{key, text, s.ID})
				}
			}
		}
		s.Occurrences(today, today.Add(horizon+1), func(d billing.Day, price int64) bool {
			leads := payments
			label := choose(c.Language, "Payment", "Zahlung")
			if trialDue != "" && d == trialDue {
				leads = trials
				label = choose(c.Language, "Trial ends", "Testphase endet")
			} else if isFree, ok := periodEnds[d]; ok {
				leads = endLeads
				label = periodEndLabel(isFree)
			}
			lead := dueLead(d, leads)
			if lead == 366 {
				return true
			}
			if d.Add(-lead) < s.Created && d != s.Next(today) {
				return true
			}
			text := fmt.Sprintf("%s · %s · %s · %s", s.Name, label, dateLabel(c.Language, d), money(c.Language, price, s.Currency))
			key := fmt.Sprintf("%s/%s/%d", s.ID, d, lead)
			result = append(result, notice{key, text, s.ID})
			return true
		})
	}
	return result
}

func (a *App) alerts(subs []billing.Subscription, c Config, now time.Time) ([]notice, error) {
	list := reminders(subs, c, now)
	if len(list) == 0 {
		return nil, nil
	}
	rows, err := a.db.Query("SELECT event FROM deliveries WHERE dismissed=1")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	seen := map[string]bool{}
	for rows.Next() {
		var key string
		if err = rows.Scan(&key); err != nil {
			return nil, err
		}
		seen[key] = true
	}
	var alerts []notice
	for _, n := range list {
		n.Key = "in/" + n.Key
		if !seen[n.Key] && !seen[n.ID] {
			seen[n.ID] = true
			alerts = append(alerts, n)
		}
	}
	return alerts, rows.Err()
}

func (a *App) dispatch(ctx context.Context, c Config, now time.Time, subs []billing.Subscription) error {
	var channels []string
	if c.PushUser != "" && c.PushToken != "" {
		channels = append(channels, "pushover")
	}
	if c.Webhook != "" {
		channels = append(channels, "webhook")
	}
	if c.Ntfy != "" {
		channels = append(channels, "ntfy")
	}
	if len(channels) == 0 {
		return nil
	}
	var result error
	for _, n := range reminders(subs, c, now) {
		for _, ch := range channels {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			key := ch + "/" + n.Key
			res, err := a.db.Exec("INSERT OR IGNORE INTO deliveries(event,day) VALUES(?,?)", key, billing.Date(now))
			if err != nil {
				return err
			}
			if rows, _ := res.RowsAffected(); rows == 0 {
				continue
			}
			if err = send(ctx, c, ch, n.Text); err != nil {
				_, e := a.db.Exec("DELETE FROM deliveries WHERE event=?", key)
				result = errors.Join(result, err, e)
			}
		}
	}
	return result
}

func (a *App) tick(ctx context.Context) error {
	a.jobsMu.Lock()
	defer a.jobsMu.Unlock()
	a.mu.RLock()
	c, _, err := settings(a.db)
	if err != nil {
		a.mu.RUnlock()
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	now := c.now(a.now())
	today := billing.Date(now)
	subs, err := loadSubscriptions(a.db)
	a.mu.RUnlock()
	if err != nil {
		return err
	}
	err = a.dispatch(ctx, c, now, subs)
	foreign := false
	for _, s := range subs {
		if s.Currency != c.Currency {
			foreign = true
			break
		}
	}
	for _, job := range []string{"backup", "rates", "updates"} {
		if job == "rates" && (!c.AutoRates || !foreign) || job == "updates" && !c.Updates {
			continue
		}
		var last string
		e := a.db.QueryRow("SELECT day FROM jobs WHERE name=?", job).Scan(&last)
		if e == nil && last == string(today) {
			continue
		}
		if e != nil && !errors.Is(e, sql.ErrNoRows) {
			return e
		}
		if job == "backup" {
			a.mu.RLock()
			e = a.saveBackup("daily")
			a.mu.RUnlock()
			if e == nil {
				e = a.prune(c.Retention)
			}
		} else {
			e = a.syncRemote(ctx, job)
		}
		if e == nil {
			_, e = a.db.Exec("INSERT OR REPLACE INTO jobs VALUES(?,?)", job, today)
		}
		err = errors.Join(err, e)
	}
	_, e := a.db.Exec("DELETE FROM sessions WHERE expires<=?", now.Unix())
	_, e2 := a.db.Exec("DELETE FROM deliveries WHERE day<?", today.Add(-370))
	return errors.Join(err, e, e2)
}

func (a *App) Run(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		if err := a.tick(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("background job failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (a *App) dismiss(r *http.Request, c Config) error {
	event := field(r, "event")
	if len(event) > 110 || len(event) < 3 || event[:3] != "in/" {
		return errInput
	}
	_, err := a.db.Exec("INSERT OR REPLACE INTO deliveries VALUES(?,?,1)", event, billing.Date(c.now(a.now())))
	return err
}
