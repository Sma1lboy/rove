package features

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
)

func TestFeaturesDoNotImportEachOther(t *testing.T) {
	root, err := filepath.Abs("../feature")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	err = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		parts := strings.Split(filepath.ToSlash(rel), "/")
		if len(parts) < 2 {
			return nil
		}
		self := parts[0]
		file, err := parser.ParseFile(fset, path, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, imp := range file.Imports {
			target := strings.Trim(imp.Path.Value, `"`)
			const prefix = "rove-native/internal/feature/"
			if !strings.HasPrefix(target, prefix) {
				continue
			}
			rest := strings.TrimPrefix(target, prefix)
			if rest == "feature" {
				continue
			}
			other := strings.Split(rest, "/")[0]
			if other != self {
				t.Errorf("%s imports feature %q", path, other)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestRegistryWiresFeatures(t *testing.T) {
	r := New()
	if len(r.Sidebar()) == 0 {
		t.Fatal("no sidebar views registered")
	}
	if len(r.Main()) == 0 {
		t.Fatal("no main views registered")
	}
}
