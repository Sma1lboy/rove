package files

import (
	"encoding/json"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
)

func TestComparePageShowsAttemptsAndKeeps(t *testing.T) {
	fb := newFake()
	fb.rowsByTask["t1"] = []diffFileRow{{Path: "src/app.ts", Status: "M", Scope: "working", Added: intp(3), Deleted: intp(1)}}
	fb.rowsByTask["t3"] = []diffFileRow{{Path: "src/login.ts", Status: "M", Scope: "working", Added: intp(1), Deleted: intp(0)}}
	fb.docFn = func(task, scope string, args map[string]any) previewReply {
		if task == "t3" {
			return previewReply{Kind: "diff", Text: "diff --git a/src/login.ts b/src/login.ts\n@@ -1 +1 @@\n-old login\n+new login\n"}
		}
		return previewReply{Kind: "diff", Text: "diff --git a/src/app.ts b/src/app.ts\n@@ -1 +1 @@\n-old app\n+new app\n"}
	}
	fb.extra = map[string]any{
		"verify.verdicts": map[string]any{"verdicts": map[string]any{"t1": map[string]any{"verdict": "PASS", "findings": 0, "current": true}, "t3": map[string]any{"verdict": "WARN", "findings": 2, "current": false}}},
		"output.read":     map[string]any{"excerpt": "Fixed add() and added tests."},
	}
	app, _ := testModel(t, fb)
	app.Tasks.Set([]bridge.TaskRow{
		{ID: "t1", Label: "One", Branch: "b1", Repo: "/r/app", Group: "g1", Kept: true, Status: "done"},
		{ID: "t3", Label: "Two", Branch: "b3", Repo: "/r/app", Group: "g1", Status: "done"},
		{ID: "t9", Label: "Other", Branch: "b9", Repo: "/r/app", Group: "g2", Status: "done"},
	})
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { compareView(app, nil) }, 900, 700)
	tt.Frame()
	tt.Advance(50 * 1e6)
	tt.Frame()
	for _, want := range []string{"对比方案", "One", "Two", "Fixed add() and added tests.", "评审通过", "评审发现 2 项（已过期）", "+3"} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q in %q", want, tt.Texts())
		}
	}
	if tt.HasText("Other") {
		t.Fatalf("other group shown")
	}
	if err := tt.Click("取消保留"); err != nil {
		t.Fatalf("unkeep: %v", err)
	}
	if got := fb.lastArgs("task.keep"); got["taskId"] != "t1" || got["kept"] != false {
		t.Fatalf("task.keep args = %+v", got)
	}
}

var _ = json.Marshal
