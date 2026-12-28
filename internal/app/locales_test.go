package app

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/ranitzky/subora/web"
)

func TestLocaleCoverage(t *testing.T) {
	en, ok := locales["en"]
	if !ok || len(en.Messages) == 0 {
		t.Fatal("missing default English locale")
	}
	if _, ok := locales["de"]; !ok {
		t.Fatal("missing German locale")
	}

	// Verify template literals and programmatic keys match the English reference.
	used := map[string]bool{}
	a := testApp(t, true)
	v := a.newView(httptest.NewRequest("GET", "/", nil), defaults("en"), "", "app", false)
	for _, o := range v.Nav {
		used[o.Text] = true
	}
	for _, o := range v.Sections {
		used[o.Text] = true
	}
	used["settings"] = true
	for _, o := range v.Sorts {
		used[o.Text] = true
	}
	for _, list := range [][]string{
		v.Statuses,
		v.Cycles,
		v.Accents,
		{"system", "dark", "light"},
		{"days", "weeks", "months", "years"},
		monthKeys,
		weekdayKeys,
		{"ready", "invalid", "duplicate"},
		{"ntfy", "bearer", "webhook", "user", "token"},
		{"freePeriodEnds", "discountedPeriodEnds", "payment", "trialEnds", "testNotification"},
	} {
		for _, key := range list {
			used[key] = true
		}
	}
	for _, col := range columns {
		key, ok := columnKeys[col]
		if !ok {
			t.Errorf("CSV column %q missing from columnKeys", col)
			continue
		}
		used[key] = true
	}

	templateFiles, err := fs.Glob(web.Files, "templates/*.html")
	if err != nil {
		t.Fatal(err)
	}
	literalPattern := regexp.MustCompile(`(?:\{\{-?\s*|\()t\s+"([^"]+)"`)
	for _, path := range templateFiles {
		raw, err := web.Files.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for _, match := range literalPattern.FindAllStringSubmatch(string(raw), -1) {
			used[match[1]] = true
		}
	}

	for key := range used {
		if _, ok := en.Messages[key]; !ok {
			t.Errorf("missing key %q from English locale", key)
		}
	}
	for key := range en.Messages {
		if !used[key] {
			t.Errorf("unused key %q in English locale", key)
		}
	}

	placeholderPattern := regexp.MustCompile(`%[sd]`)
	for code, loc := range locales {
		if strings.TrimSpace(loc.Name) == "" {
			t.Errorf("%s: missing native language name", code)
		}
		if len(loc.Messages) != len(en.Messages) {
			t.Errorf("%s: has %d keys, want %d", code, len(loc.Messages), len(en.Messages))
		}
		for key, enVal := range en.Messages {
			val, exists := loc.Messages[key]
			if !exists || strings.TrimSpace(val) == "" {
				t.Errorf("%s: missing or empty key %q", code, key)
				continue
			}
			wantPlaceholders := placeholderPattern.FindAllString(enVal, -1)
			gotPlaceholders := placeholderPattern.FindAllString(val, -1)
			if !slices.Equal(gotPlaceholders, wantPlaceholders) {
				t.Errorf("%s: key %q placeholders = %v, want %v", code, key, gotPlaceholders, wantPlaceholders)
			}
		}
		for key := range loc.Messages {
			if _, exists := en.Messages[key]; !exists {
				t.Errorf("%s: extra key %q not present in English locale", code, key)
			}
		}
		for _, key := range monthKeys {
			if len([]rune(loc.Messages[key])) < 3 {
				t.Errorf("%s: month %q (%q) must have at least 3 characters", code, key, loc.Messages[key])
			}
		}
	}
}

func TestTranslateFallbacksAndLanguages(t *testing.T) {
	if got := translate("fr", "overview"); got != "Overview" {
		t.Errorf("unknown language fallback = %q, want %q", got, "Overview")
	}
	if got := translate("de", "nonexistentKey"); got != "nonexistentKey" {
		t.Errorf("unknown key fallback = %q, want %q", got, "nonexistentKey")
	}
	if !hasLocale("en") || !hasLocale("de") || hasLocale("zz") {
		t.Errorf("unexpected hasLocale results")
	}
	if len(languageOptions) < 2 || languageOptions[0].Key != "de" || languageOptions[1].Key != "en" {
		t.Errorf("unexpected languageOptions: %+v", languageOptions)
	}
}

func TestRenderInAllLocales(t *testing.T) {
	for code := range locales {
		t.Run(code, func(t *testing.T) {
			a := testApp(t, true)
			c, _, _ := settings(a.db)
			c.Language = code
			if err := saveConfig(a.db, c); err != nil {
				t.Fatal(err)
			}
			s := fixture(5)
			if err := saveSub(a.db, s); err != nil {
				t.Fatal(err)
			}
			h := a.Handler()
			for _, path := range []string{"/", "/subscriptions", "/calendar", "/stats", "/subscriptions?edit=" + s.ID, "/?panel=settings", "/?panel=general", "/?panel=display", "/?panel=notifications", "/?panel=data", "/?panel=about"} {
				w := requestForm(h, "GET", path, nil, nil)
				if w.Code != http.StatusOK {
					t.Fatalf("%s (%s): status %d", code, path, w.Code)
				}
				if strings.Contains(w.Body.String(), "ZgotmplZ") {
					t.Fatalf("%s (%s): template escaping sentinel found", code, path)
				}
			}
		})
	}
}
