package i18n_test

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	_ "rove-native/internal/features"
	"rove-native/internal/i18n"
	_ "rove-native/internal/shell"
)

func TestCatalogsHaveSameKeys(t *testing.T) {
	namespaces := i18n.Namespaces()
	if len(namespaces) < 4 {
		t.Fatalf("registered namespaces = %v, want feature catalogs registered", namespaces)
	}
	for _, ns := range namespaces {
		zh := i18n.Keys(ns, "zh")
		en := i18n.Keys(ns, "en")
		if len(zh) == 0 {
			t.Errorf("namespace %q has no zh keys", ns)
		}
		inEn := map[string]bool{}
		for _, k := range en {
			inEn[k] = true
		}
		for _, k := range zh {
			if !inEn[k] {
				t.Errorf("key %q missing from en", k)
			}
			delete(inEn, k)
		}
		for k := range inEn {
			t.Errorf("key %q missing from zh", k)
		}
	}
}

func TestDefaultIsChinese(t *testing.T) {
	i18n.Set("")
	if i18n.Current() != "zh" || i18n.T("chat.send") != "发送" {
		t.Fatalf("default locale = %q, T = %q", i18n.Current(), i18n.T("chat.send"))
	}
	i18n.Set("en")
	if i18n.Current() != "en" || i18n.T("chat.send") != "Send" {
		t.Fatalf("en locale = %q, T = %q", i18n.Current(), i18n.T("chat.send"))
	}
	i18n.Set("zh")
}

func TestCodeKeysExist(t *testing.T) {
	root, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	keyRe := regexp.MustCompile(`\bT\("([a-z0-9_.]+)"\)`)
	used := map[string][]string{}
	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		rel, _ := filepath.Rel(root, path)
		if strings.HasPrefix(rel, "internal/i18n") {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, m := range keyRe.FindAllStringSubmatch(string(data), -1) {
			used[m[1]] = append(used[m[1]], rel)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(used) == 0 {
		t.Fatal("no T() calls found")
	}
	for key, files := range used {
		if !i18n.Has("zh", key) {
			t.Errorf("T(%q) used in %v has no zh entry", key, files)
		}
		if !i18n.Has("en", key) {
			t.Errorf("T(%q) used in %v has no en entry", key, files)
		}
	}
}
