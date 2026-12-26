package files

import (
	"testing"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
)

func intp(n int) *int { return &n }

func TestPrActionsAndPromptAction(t *testing.T) {
	dirty := &bridge.TaskRow{ID: "t1", Repo: "/r/app", Changes: &bridge.RowChanges{Added: intp(2), Deleted: intp(1), Ahead: intp(1)}}
	got := prActionsFor(*dirty)
	if len(got) != 2 || got[0].kind != "commit" || got[1].kind != "createPR" {
		t.Fatalf("dirty actions = %+v", got)
	}
	failing := &bridge.TaskRow{ID: "t1", Repo: "/r/app", PR: &bridge.TaskPR{Lifecycle: "open", CheckState: "failing", Mergeable: "CONFLICTING"}}
	got = prActionsFor(*failing)
	if len(got) != 2 || got[0].kind != "conflicts" || got[1].kind != "fixCI" {
		t.Fatalf("failing actions = %+v", got)
	}
	behind := &bridge.TaskRow{ID: "t1", Repo: "/r/app", PR: &bridge.TaskPR{Lifecycle: "open", CheckState: "passing", MergeState: "BEHIND"}}
	if got := prActionsFor(*behind); len(got) != 1 || got[0].kind != "behind" {
		t.Fatalf("behind actions = %+v", got)
	}
	archived := &bridge.TaskRow{ID: "t1", Repo: "/r/app", Archived: true, Changes: &bridge.RowChanges{Added: intp(1)}}
	if len(prActionsFor(*archived)) != 0 {
		t.Fatalf("archived has actions")
	}

	fb := newFake()
	fb.files = []string{"a.go"}
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Scope: "working", Added: intp(1), Deleted: intp(0)}}
	app, m := testModel(t, fb)
	app.Tasks.Set([]bridge.TaskRow{*dirty})
	var drafted string
	composerHandle = feature.ComposerHandle{
		DraftFor:    func(string) string { return "" },
		SetDraftFor: func(_ string, text string) { drafted = text },
		Focus:       func() {},
	}
	defer func() { composerHandle = feature.ComposerHandle{} }()
	s := m.session("t1")
	m.runPrAction(s, *dirty, "commit")
	if drafted != "PROMPT:commit" || s.fileNoticeErr || s.fileNotice == "" {
		t.Fatalf("draft=%q notice=%q err=%v", drafted, s.fileNotice, s.fileNoticeErr)
	}
	m.runPrAction(s, *failing, "fixCI")
	if s.fileNoticeErr || s.fileNotice == "" {
		t.Fatalf("fixCI notice err=%v %q", s.fileNoticeErr, s.fileNotice)
	}
}
