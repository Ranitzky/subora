package billing

import (
	"slices"
	"testing"
)

func sample() Subscription {
	return Subscription{Name: "Stream", Since: "2023-01-01", Created: "2023-01-01", Anchor: "2024-01-31", Every: 1, Unit: "month", Currency: "EUR", Prices: []Price{{"2023-01-01", 1000}}}
}

func TestCalendar(t *testing.T) {
	s := sample()
	for _, tc := range []struct {
		unit       string
		n          int
		from, want Day
	}{{"month", 1, "2023-02-01", "2023-02-28"}, {"month", 1, "2024-02-01", "2024-02-29"}, {"month", 1, "2024-03-01", "2024-03-31"}, {"month", 3, "2024-02-01", "2024-04-30"}, {"month", 6, "2024-02-01", "2024-07-31"}, {"year", 2, "2024-02-01", "2026-01-31"}, {"week", 4, "2024-02-01", "2024-02-28"}, {"day", 3, "2024-02-01", "2024-02-03"}} {
		s.Unit = tc.unit
		s.Every = tc.n
		if got := s.Next(tc.from); got != tc.want {
			t.Errorf("%+v => %s", tc, got)
		}
	}
}

func TestHistory(t *testing.T) {
	s := sample()
	s.Price(Price{"2024-03-01", 1300})
	s.Price(Price{"2024-02-01", 1100})
	s.Price(Price{"2024-02-01", 1200})
	s.Stop("2024-03-25", "2024-04-01")
	if !s.Valid() || s.Next("2024-03-01") != "" || s.Status("2024-03-28") != "cancelled" || s.Status("2024-04-02") != "ended" {
		t.Fatal(s)
	}
	s.Resume("2024-04-10")
	var got []int64
	s.Occurrences("2024-01-01", "2024-05-01", func(_ Day, n int64) bool { got = append(got, n); return true })
	if !slices.Equal(got, []int64{1000, 1200, 1300}) {
		t.Fatal(got)
	}
	s.Trial = s.Anchor
	if s.Next("2023-01-01") != s.Anchor || s.Status("2023-12-31") != "trial" || s.Status(s.Anchor) != "active" {
		t.Fatal(s)
	}
}

func TestMoney(t *testing.T) {
	s := sample()
	s.Unit = "year"
	if s.Average(12000, false) != 1000 || s.Average(12000, true) != 12000 {
		t.Fatal("annual")
	}
	if n, e := Money("12,09"); e != nil || n != 1209 {
		t.Fatal(n, e)
	}
	if _, e := Money("12.099"); e == nil {
		t.Fatal("rounding")
	}
	rates := Rates{"EUR": 100000000, "USD": 125000000}
	if n, ok := rates.Convert(1250, "USD", "EUR"); !ok || n != 1000 {
		t.Fatal(n)
	}
	if _, ok := rates.Convert(1250, "CAD", "EUR"); ok {
		t.Fatal("mixed currencies")
	}
}

func TestReschedulingDoesNotRewriteHistory(t *testing.T) {
	s := sample()
	s.SetSchedule("2024-02-01", "2024-02-29", "month", 1)
	if s.Next("2024-03-01") != "2024-03-31" {
		t.Fatal("lost original anchor")
	}
	s.SetSchedule("2024-03-01", "2024-06-05", "month", 1)
	if s.Next("2024-03-01") != "2024-06-05" {
		t.Fatal("earlier phantom payments")
	}
	s.SetSchedule("2024-06-06", "2025-02-01", "year", 1)
	var days []Day
	s.Occurrences("2024-01-01", "2025-03-01", func(day Day, _ int64) bool { days = append(days, day); return true })
	if !slices.Equal(days, []Day{"2024-01-31", "2024-02-29", "2024-06-05", "2025-02-01"}) {
		t.Fatal(days)
	}
}

func TestBackdatedCancellation(t *testing.T) {
	s := sample()
	s.Stop("2024-07-20", "2024-02-29")
	if next := s.Next("2024-03-01"); next != "" {
		t.Fatalf("charge after end: %s", next)
	}
	if next := s.Next("2024-02-01"); next != "2024-02-29" {
		t.Fatal(next)
	}
	s.Resume("2024-08-03")
	if next := s.Next("2024-03-01"); next != "2024-08-31" {
		t.Fatal(next)
	}
}

func TestEditAfterTrial(t *testing.T) {
	s := sample()
	s.Trial = s.Anchor
	s.SetSchedule("2024-03-01", "2024-04-04", "year", 1)
	if !s.Valid() || s.Next("2024-03-01") != "2024-04-04" {
		t.Fatal(s)
	}
	if s.Next("2023-01-01") != s.Trial {
		t.Fatal("lost trial history")
	}
}

func TestCorrectPriceSchedule(t *testing.T) {
	s := sample()
	original := s.Prices[0].From
	if s.RemovePrice(original) {
		t.Fatal("removed initial price")
	}
	s.Price(Price{"2027-01-01", 1800})
	s.Price(Price{"2027-03-01", 1000})
	if s.PriceAt("2027-02-01") != 1800 || s.PriceAt("2027-03-01") != 1000 {
		t.Fatal(s.Prices)
	}
	if !s.RemovePrice("2027-03-01") || s.PriceAt("2027-03-01") != 1800 || s.RemovePrice("2027-03-01") {
		t.Fatal(s.Prices)
	}
}

func TestAddPeriodAndPaidTrials(t *testing.T) {
	if got := Day("2026-12-31").AddPeriod(2, "month"); got != "2027-02-28" {
		t.Fatalf("got %s", got)
	}
	if got := Day("2024-02-29").AddPeriod(1, "year"); got != "2025-02-28" {
		t.Fatalf("got %s", got)
	}
	if got := Day("2026-12-20").AddPeriod(2, "week"); got != "2027-01-03" {
		t.Fatalf("got %s", got)
	}

	// Recurring paid trial: 0.99/month for 3 months, then 4.99/month.
	rec := Subscription{
		Name: "Audible", Since: "2026-01-31", Created: "2026-01-31",
		Anchor: "2026-01-31", First: "2026-01-31", Every: 1, Unit: "month", Currency: "EUR",
		Trial: "2026-04-30", TrialCents: 99,
		Prices: []Price{{"2026-01-31", 499}},
	}
	if !rec.Valid() || !rec.InPaidTrial("2026-02-15") || rec.InPaidTrial("2026-04-30") {
		t.Fatal(rec)
	}
	if rec.Status("2026-04-29") != "trial" || rec.Status("2026-04-30") != "active" {
		t.Fatal(rec.Status("2026-04-29"), rec.Status("2026-04-30"))
	}
	if rec.Next("2026-02-01") != "2026-02-28" || rec.PriceAt("2026-02-28") != 99 || rec.RegularPriceAt("2026-02-28") != 499 {
		t.Fatal(rec.Next("2026-02-01"), rec.PriceAt("2026-02-28"), rec.RegularPriceAt("2026-02-28"))
	}
	var gotDays []Day
	var gotPrices []int64
	rec.Occurrences("2026-01-01", "2026-06-01", func(d Day, n int64) bool {
		gotDays = append(gotDays, d)
		gotPrices = append(gotPrices, n)
		return true
	})
	if !slices.Equal(gotDays, []Day{"2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"}) ||
		!slices.Equal(gotPrices, []int64{99, 99, 99, 499, 499}) {
		t.Fatal(gotDays, gotPrices)
	}
	if rec.CurrentAverage("2026-02-15", 99, false) != 99 || rec.CurrentAverage("2026-05-01", 499, false) != 499 {
		t.Fatal("recurring trial average")
	}

	// Cancelling before regular price preserves trial payments and stops renewal.
	cancelled := rec
	cancelled.Stop("2026-04-01", "2026-04-29")
	gotPrices = nil
	cancelled.Occurrences("2026-01-01", "2026-06-01", func(_ Day, n int64) bool { gotPrices = append(gotPrices, n); return true })
	if !slices.Equal(gotPrices, []int64{99, 99, 99}) || cancelled.Next("2026-04-01") != "" || cancelled.InPaidTrial("2026-04-01") {
		t.Fatal(gotPrices, cancelled.Next("2026-04-01"))
	}

	// One-time paid trial: 0.99 once for 3 months, then 4.99/month.
	once := Subscription{
		Name: "Spotify", Since: "2026-01-15", Created: "2026-01-15",
		Anchor: "2026-04-15", First: "2026-04-15", Every: 1, Unit: "month", Currency: "EUR",
		Trial: "2026-04-15", TrialCents: 99, TrialOnce: true,
		Prices: []Price{{"2026-01-15", 499}},
	}
	if !once.Valid() || once.Next("2026-01-15") != "2026-01-15" || once.Next("2026-01-16") != "2026-04-15" {
		t.Fatal(once)
	}
	gotDays, gotPrices = nil, nil
	once.Occurrences("2026-01-01", "2026-06-01", func(d Day, n int64) bool {
		gotDays = append(gotDays, d)
		gotPrices = append(gotPrices, n)
		return true
	})
	if !slices.Equal(gotDays, []Day{"2026-01-15", "2026-04-15", "2026-05-15"}) ||
		!slices.Equal(gotPrices, []int64{99, 499, 499}) {
		t.Fatal(gotDays, gotPrices)
	}
	if once.CurrentAverage("2026-02-01", 99, false) != 33 || once.CurrentAverage("2026-02-01", 99, true) != 396 {
		t.Fatal(once.CurrentAverage("2026-02-01", 99, false), once.CurrentAverage("2026-02-01", 99, true))
	}

	// Validation rejects inconsistent trial fields.
	bad := sample()
	bad.TrialCents = 99
	if bad.Valid() {
		t.Fatal("accepted trial price without trial date")
	}
	bad.Trial = bad.Since
	if bad.Valid() {
		t.Fatal("accepted paid trial ending on start date")
	}
	bad.Trial = "2024-01-01"
	bad.TrialCents = 0
	bad.TrialOnce = true
	if bad.Valid() {
		t.Fatal("accepted one-time flag on free trial")
	}
}

func TestHistoryStartSetSinceAndDefaultNext(t *testing.T) {
	if got := HistoryStart("2026-12-20"); got != "2025-12-20" {
		t.Fatalf("got %s", got)
	}
	if got := HistoryStart("2024-02-29"); got != "2023-02-28" {
		t.Fatalf("got %s", got)
	}

	s := Subscription{
		Name: "Cloud", Since: "2026-01-15", Created: "2026-12-20",
		Anchor: "2026-01-15", First: "2026-01-15", Every: 1, Unit: "month", Currency: "EUR",
		Prices: []Price{{"2026-01-15", 999}, {"2026-04-01", 1299}, {"2026-09-01", 1499}},
	}
	s.SetSince("2025-12-20")
	if s.Since != "2025-12-20" || s.Prices[0].From != "2025-12-20" || len(s.Prices) != 3 {
		t.Fatalf("earlier SetSince failed: %+v", s.Prices)
	}
	s.SetSince("2026-06-01")
	if s.Since != "2026-06-01" || len(s.Prices) != 2 || s.Prices[0] != (Price{"2026-06-01", 1299}) || s.Prices[1] != (Price{"2026-09-01", 1499}) {
		t.Fatalf("later SetSince failed: %+v", s.Prices)
	}

	s.SetSchedule("2026-12-20", "2027-01-10", "month", 1)
	if s.Next("2026-12-20") != "2027-01-10" || s.DefaultNext("2026-12-20") != "2027-01-01" {
		t.Fatalf("next=%s default=%s", s.Next("2026-12-20"), s.DefaultNext("2026-12-20"))
	}
}

func TestFreeAndDiscountedPeriods(t *testing.T) {
	// Humble Bundle style: skip May without cancelling, resume in June on original cadence.
	s := Subscription{
		Name: "Humble Choice", Since: "2026-01-01", Created: "2026-01-01",
		Anchor: "2026-01-01", First: "2026-01-01", Every: 1, Unit: "month", Currency: "EUR",
		Prices: []Price{{"2026-01-01", 999}},
	}
	if !s.AddPeriod(Period{From: "2026-05-01", Until: "2026-06-01", Cents: 0}) {
		t.Fatal("failed to add free period")
	}
	if s.Status("2026-04-15") != "active" || s.Status("2026-05-01") != "free" || s.Status("2026-05-31") != "free" || s.Status("2026-06-01") != "active" {
		t.Fatalf("unexpected statuses: apr=%s may1=%s may31=%s jun1=%s", s.Status("2026-04-15"), s.Status("2026-05-01"), s.Status("2026-05-31"), s.Status("2026-06-01"))
	}
	if s.Next("2026-04-15") != "2026-06-01" || s.Next("2026-05-15") != "2026-06-01" {
		t.Fatalf("unexpected next: apr=%s may=%s", s.Next("2026-04-15"), s.Next("2026-05-15"))
	}
	if s.PriceAt("2026-05-15") != 0 || s.RegularPriceAt("2026-05-15") != 999 || s.CurrentAverage("2026-05-15", 0, false) != 0 {
		t.Fatalf("unexpected pricing during free period: price=%d reg=%d avg=%d", s.PriceAt("2026-05-15"), s.RegularPriceAt("2026-05-15"), s.CurrentAverage("2026-05-15", 0, false))
	}
	var days []Day
	var prices []int64
	s.Occurrences("2026-03-01", "2026-08-01", func(d Day, n int64) bool {
		days = append(days, d)
		prices = append(prices, n)
		return true
	})
	if !slices.Equal(days, []Day{"2026-03-01", "2026-04-01", "2026-06-01", "2026-07-01"}) ||
		!slices.Equal(prices, []int64{999, 999, 999, 999}) {
		t.Fatalf("unexpected occurrences: %v %v", days, prices)
	}

	// Overlapping periods are rejected; adjacent periods are allowed.
	if s.AddPeriod(Period{From: "2026-05-15", Until: "2026-06-15"}) {
		t.Fatal("accepted overlapping period")
	}
	if !s.AddPeriod(Period{From: "2026-06-01", Until: "2026-08-01", Cents: 500}) {
		t.Fatal("rejected adjacent discounted period")
	}
	if !s.InDiscount("2026-06-15") || s.InDiscount("2026-05-15") || s.Status("2026-06-15") != "active" {
		t.Fatalf("unexpected discount state")
	}
	if s.PriceAt("2026-06-01") != 500 || s.PriceAt("2026-07-01") != 500 || s.PriceAt("2026-08-01") != 999 {
		t.Fatalf("unexpected discounted prices: jun=%d jul=%d aug=%d", s.PriceAt("2026-06-01"), s.PriceAt("2026-07-01"), s.PriceAt("2026-08-01"))
	}
	days, prices = nil, nil
	s.Occurrences("2026-04-01", "2026-09-01", func(d Day, n int64) bool {
		days = append(days, d)
		prices = append(prices, n)
		return true
	})
	if !slices.Equal(days, []Day{"2026-04-01", "2026-06-01", "2026-07-01", "2026-08-01"}) ||
		!slices.Equal(prices, []int64{999, 500, 500, 999}) {
		t.Fatalf("unexpected mixed occurrences: %v %v", days, prices)
	}

	// RemovePeriod restores the regular schedule; SetSince trims older periods.
	if !s.RemovePeriod("2026-06-01") || s.RemovePeriod("2026-06-01") {
		t.Fatal("RemovePeriod failed")
	}
	s.SetSince("2026-05-15")
	if len(s.Periods) != 1 || s.Periods[0].From != "2026-05-15" {
		t.Fatalf("SetSince failed to clamp period: %+v", s.Periods)
	}
	s.SetSince("2026-06-01")
	if len(s.Periods) != 0 {
		t.Fatalf("SetSince failed to drop past period: %+v", s.Periods)
	}

	// One-time discounted period and shifted billing date on annual subscription.
	annual := Subscription{
		Name: "IDE", Since: "2026-01-15", Created: "2026-01-15",
		Anchor: "2026-01-15", First: "2026-01-15", Every: 1, Unit: "year", Currency: "EUR",
		Prices: []Price{{"2026-01-15", 12000}},
	}
	if !annual.AddPeriod(Period{From: "2027-01-15", Until: "2027-02-15", Cents: 0, Shift: true}) {
		t.Fatal("failed to add shifted period")
	}
	if annual.Next("2026-12-20") != "2027-02-15" || annual.Next("2027-02-16") != "2028-02-15" {
		t.Fatalf("unexpected shifted annual next: %s / %s", annual.Next("2026-12-20"), annual.Next("2027-02-16"))
	}

	once := Subscription{
		Name: "ChatGPT", Since: "2026-01-10", Created: "2026-01-10",
		Anchor: "2026-01-10", First: "2026-01-10", Every: 1, Unit: "month", Currency: "EUR",
		Prices: []Price{{"2026-01-10", 2000}},
	}
	if !once.AddPeriod(Period{From: "2026-05-10", Until: "2026-08-10", Cents: 1500, Once: true}) {
		t.Fatal("failed to add one-time discounted period")
	}
	days, prices = nil, nil
	once.Occurrences("2026-04-01", "2026-09-01", func(d Day, n int64) bool {
		days = append(days, d)
		prices = append(prices, n)
		return true
	})
	if !slices.Equal(days, []Day{"2026-04-10", "2026-05-10", "2026-08-10"}) ||
		!slices.Equal(prices, []int64{2000, 1500, 2000}) {
		t.Fatalf("unexpected one-time occurrences: %v %v", days, prices)
	}
	if once.CurrentAverage("2026-06-01", 1500, false) != 500 || once.CurrentAverage("2026-06-01", 1500, true) != 6000 {
		t.Fatalf("unexpected one-time average: mo=%d yr=%d", once.CurrentAverage("2026-06-01", 1500, false), once.CurrentAverage("2026-06-01", 1500, true))
	}

	// Short-month anchor preserved when Shift is false.
	monthEnd := Subscription{
		Name: "Cloud", Since: "2026-01-31", Created: "2026-01-31",
		Anchor: "2026-01-31", First: "2026-01-31", Every: 1, Unit: "month", Currency: "EUR",
		Prices: []Price{{"2026-01-31", 1000}},
	}
	monthEnd.AddPeriod(Period{From: "2026-02-28", Until: "2026-03-28"})
	if got := monthEnd.Next("2026-02-10"); got != "2026-03-31" {
		t.Fatalf("lost short-month anchor: %s", got)
	}

	// Validation rejects invalid periods.
	bad := sample()
	bad.Periods = []Period{{From: "2024-01-01", Until: "2024-02-01", Cents: 0, Once: true}}
	if bad.Valid() {
		t.Fatal("accepted Once with Cents=0")
	}
	bad.Periods = []Period{{From: "2024-01-01", Until: "2024-01-01"}}
	if bad.Valid() {
		t.Fatal("accepted zero-length period")
	}
	bad.Periods = []Period{{From: "2022-12-31", Until: "2023-02-01"}}
	if bad.Valid() {
		t.Fatal("accepted period before Since")
	}
}
