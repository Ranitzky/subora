package app

import (
	"cmp"
	"encoding/json"
	"fmt"
	"io/fs"
	"slices"
	"strings"

	"github.com/ranitzky/subora/web"
)

type locale struct {
	Name     string            `json:"name"`
	Messages map[string]string `json:"messages"`
}

var (
	locales         = loadLocales()
	languageOptions = buildLanguageOptions()
)

func loadLocales() map[string]locale {
	files, err := fs.Glob(web.Files, "locales/*.json")
	if err != nil {
		panic(err)
	}
	result := make(map[string]locale, len(files))
	for _, file := range files {
		raw, err := web.Files.ReadFile(file)
		if err != nil {
			panic(err)
		}
		var l locale
		if err := json.Unmarshal(raw, &l); err != nil {
			panic(fmt.Errorf("%s: %w", file, err))
		}
		code := strings.TrimSuffix(strings.TrimPrefix(file, "locales/"), ".json")
		result[code] = l
	}
	return result
}

func buildLanguageOptions() []option {
	list := make([]option, 0, len(locales))
	for code, l := range locales {
		list = append(list, option{Key: code, Text: l.Name})
	}
	slices.SortFunc(list, func(a, b option) int {
		return cmp.Compare(a.Key, b.Key)
	})
	return list
}

func hasLocale(lang string) bool {
	_, ok := locales[lang]
	return ok
}

func translate(lang, key string) string {
	if v := locales[lang].Messages[key]; v != "" {
		return v
	}
	if v := locales["en"].Messages[key]; v != "" {
		return v
	}
	return key
}
