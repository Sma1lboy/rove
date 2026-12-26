package files

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
)

func TestOverlapStripShowsSharedFilesAcrossSessions(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.texts["a.go"] = "package a\n"
	fb.revs["a.go"] = "r1"
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Scope: "working", Added: intPtr(1), Deleted: intPtr(0)}}
	fb.rowsByTask["t2"] = []diffFileRow{
		{Path: "a.go", Status: "U", Scope: "branch"},
		{Path: "other.go", Status: "M", Scope: "working"},
	}
	app, m := testModel(t, fb)
	app.Tasks.Set([]bridge.TaskRow{
		{ID: "t1", Label: "One", Repo: "/r/app", RepoID: "rp"},
		{ID: "t2", Label: "Two", Repo: "/r/app", RepoID: "rp"},
		{ID: "t3", Label: "Three", Repo: "/r/other", RepoID: "rp2"},
		{ID: "t4", Label: "Gone", Repo: "/r/app", RepoID: "rp", Archived: true},
	})
	tt := ui.NewTester(func() { view(app, m, panelChanges) }, 460, 820)
	s := m.session("t1")
	tt.Frame()
	if s.overlapPeers != 1 || s.overlapCount != 1 || len(s.overlapMatches) != 1 {
		t.Fatalf("overlap: peers=%d count=%d matches=%+v", s.overlapPeers, s.overlapCount, s.overlapMatches)
	}
	if !tt.HasText("共同修改的文件") || !tt.HasText("Two") {
		t.Fatalf("overlap strip missing: %q", tt.Texts())
	}
	if err := tt.Click("a.go (未提交) → Two (Git 冲突)"); err != nil {
		t.Fatalf("overlap row: %v", err)
	}
	if app.Selected.Peek() != "t2" {
		t.Fatalf("selected = %q", app.Selected.Peek())
	}
	if got := m.session("t2").scope.Peek(); got != scopeCommitted {
		t.Fatalf("target scope = %v", got)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func intPtr(n int) *int { return &n }
