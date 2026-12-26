package i18n

import (
	"sort"
	"strings"

	"github.com/egoist/mygo/ui"
)

var current = ui.NewSignal("zh")

var (
	catalogs   = map[string]map[string]string{"zh": {}, "en": {}}
	namespaces []string
	registered = map[string]bool{}
)

func Normalize(locale string) string {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(locale)), "en") {
		return "en"
	}
	return "zh"
}

func Set(locale string) {
	current.Set(Normalize(locale))
}

func Current() string {
	return current.Get()
}

func LocalePeek() string {
	return current.Peek()
}

func Register(namespace string, zh, en map[string]string) {
	if namespace == "" || registered[namespace] {
		panic("i18n: namespace " + namespace + " is empty or already registered")
	}
	registered[namespace] = true
	namespaces = append(namespaces, namespace)
	prefix := namespace + "."
	for _, pair := range [...]struct {
		locale string
		table  map[string]string
	}{{"zh", zh}, {"en", en}} {
		for key, text := range pair.table {
			if !strings.HasPrefix(key, prefix) {
				panic("i18n: key " + key + " in " + namespace + " must start with " + prefix)
			}
			if _, exists := catalogs[pair.locale][key]; exists {
				panic("i18n: duplicate key " + key)
			}
			catalogs[pair.locale][key] = text
		}
	}
}

func T(key string) string {
	return lookup(current.Get(), key)
}

func Peek(key string) string {
	return lookup(current.Peek(), key)
}

func lookup(locale, key string) string {
	if text, ok := catalogs[locale][key]; ok {
		return text
	}
	if text, ok := catalogs["zh"][key]; ok {
		return text
	}
	return key
}

func Namespaces() []string {
	return append([]string(nil), namespaces...)
}

func Keys(namespace, locale string) []string {
	prefix := namespace + "."
	var keys []string
	for key := range catalogs[locale] {
		if strings.HasPrefix(key, prefix) {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	return keys
}

func Has(locale, key string) bool {
	_, ok := catalogs[locale][key]
	return ok
}
