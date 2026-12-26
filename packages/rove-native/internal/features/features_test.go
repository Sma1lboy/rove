package features

import (
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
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
	if len(r.Pages()) == 0 || r.DefaultPage() == "" {
		t.Fatal("no pages registered")
	}
	if len(r.Panels()) == 0 {
		t.Fatal("no panels registered")
	}
	if _, ok := r.Tool("Bash"); !ok {
		t.Fatal("no Bash tool card registered")
	}
	if _, ok := r.Tool("mcp__some-server__some_tool"); !ok {
		t.Fatal("MCP prefix tool card not registered")
	}
	if len(r.ComposerControls()) == 0 || len(r.ComposerAreas()) == 0 || len(r.ComposerKeyHooks()) == 0 {
		t.Fatal("composer seams are not wired")
	}
	if len(r.Commands()) < 4 {
		t.Fatalf("commands = %d, want palette, sidebar, prev/next session, panel", len(r.Commands()))
	}
	for _, id := range []string{"shell.command-palette", "shell.toggle-sidebar", "session.previous", "session.next", "panel.session-info"} {
		if _, ok := r.Command(id); !ok {
			t.Errorf("command %q missing", id)
		}
	}
}

func TestFullShellBuilds(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	tt := ui.NewTester(shell.View(app, New()), 1280, 820)
	if !tt.HasText("One") {
		t.Fatalf("session title missing from full shell: %q", tt.Texts())
	}
	if _, ok := tt.Find(i18n.Peek("files.panelTitle")); !ok {
		t.Error("session page has no panel buttons")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}
