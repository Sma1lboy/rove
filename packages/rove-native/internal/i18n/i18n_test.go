package i18n

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestCatalogsHaveSameKeys(t *testing.T) {
	for k := range zh {
		if _, ok := en[k]; !ok {
			t.Errorf("key %q missing from en", k)
		}
	}
	for k := range en {
		if _, ok := zh[k]; !ok {
			t.Errorf("key %q missing from zh", k)
		}
	}
}

func TestDefaultIsChinese(t *testing.T) {
	Set("")
	if Current() != "zh" || T("chat.send") != "发送" {
		t.Fatalf("default locale = %q, T = %q", Current(), T("chat.send"))
	}
	Set("en")
	if Current() != "en" || T("chat.send") != "Send" {
		t.Fatalf("en locale = %q, T = %q", Current(), T("chat.send"))
	}
	Set("zh")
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
		if _, ok := zh[key]; !ok {
			t.Errorf("T(%q) used in %v has no zh entry", key, files)
		}
		if _, ok := en[key]; !ok {
			t.Errorf("T(%q) used in %v has no en entry", key, files)
		}
	}
}
