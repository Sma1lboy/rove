package files

import (
	"testing"

	"github.com/egoist/mygo/ui"
)

func ptr[T any](v T) *T { return &v }

func TestChecksSectionStatesAndLogs(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.texts["a.go"] = "package a\n"
	fb.revs["a.go"] = "r1"
	fb.checks = prChecksReply{
		Outcome: "ok", Total: 3,
		Checks: []prCheck{
			{Name: "lint", State: "pass", DurationMs: ptr(int64(42000))},
			{Name: "test", State: "fail", RunID: ptr("42"), URL: "https://example.com/42"},
			{Name: "build", State: "pending"},
		},
		Mergeable:  "MERGEABLE",
		MergeState: "CLEAN",
		Review:     "APPROVED",
	}
	fb.logReply = prCheckLogReply{Outcome: "ok", Tail: "FAIL test\nboom"}
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 460, 780)
	s := m.session("t1")
	tt.Frame()
	if !tt.HasText("1/3 通过") || !tt.HasText("1 个失败") || !tt.HasText("可合并") || !tt.HasText("已批准") {
		t.Fatalf("checks header missing: %q", tt.Texts())
	}
	if !tt.HasText("lint") || !tt.HasText("test") || !tt.HasText("build") || !tt.HasText("42s") {
		t.Fatalf("check rows missing: %q", tt.Texts())
	}
	// Failed rows open their log.
	if err := tt.Click("test: 日志"); err != nil {
		t.Fatalf("open log: %v", err)
	}
	tt.Frame()
	if log := fb.last("pr.checkLog"); log.args["runId"] != "42" || log.args["job"] != "test" || log.args["taskId"] != "t1" {
		t.Fatalf("checkLog args = %+v", log.args)
	}
	if !tt.HasText("FAIL test\nboom") {
		t.Fatalf("log tail missing: %q", tt.Texts())
	}
	// Collapsing hides the rows.
	if err := tt.Click("1/3 通过 · 1 个失败 · 1 个进行中 · 可合并 · 已批准"); err != nil {
		t.Fatalf("collapse: %v", err)
	}
	tt.Frame()
	if tt.HasText("lint") || tt.HasText("test: 日志") {
		t.Fatalf("checks stayed expanded: %q", tt.Texts())
	}
	// Refresh asks fresh.
	if err := tt.Click("刷新"); err != nil {
		t.Fatalf("refresh: %v", err)
	}
	if fb.last("pr.checks").args["fresh"] != true {
		t.Fatalf("refresh args = %+v", fb.last("pr.checks").args)
	}

	// No checks on the PR.
	fb.checks = prChecksReply{Outcome: "ok", Total: 0}
	m.loadChecks(s, true)
	tt.Frame()
	if !tt.HasText("没有检查") {
		t.Fatalf("no-checks state: %q", tt.Texts())
	}
	// Unavailable PR read.
	fb.checks = prChecksReply{Outcome: "unavailable", Detail: "gh missing"}
	m.loadChecks(s, true)
	tt.Frame()
	if !tt.HasText("读不到这个 PR：gh missing") {
		t.Fatalf("unavailable state: %q", tt.Texts())
	}
	// No PR hides the section.
	fb.checks = prChecksReply{Outcome: "none"}
	m.loadChecks(s, true)
	tt.Frame()
	if tt.HasText("没有检查") || tt.HasText("读不到这个 PR") {
		t.Fatalf("none state should hide: %q", tt.Texts())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestCheckHelpers(t *testing.T) {
	if got := formatDuration(45000); got != "45s" {
		t.Errorf("duration 45s = %q", got)
	}
	if got := formatDuration(125000); got != "2m05s" {
		t.Errorf("duration 125s = %q", got)
	}
	if got := formatDuration(3720000); got != "1h02m" {
		t.Errorf("duration 1h2m = %q", got)
	}
	fail, pending, pass, skipped := checkCounts([]prCheck{{State: "fail"}, {State: "pending"}, {State: "pass"}, {State: "skipped"}, {State: "pass"}})
	if fail != 1 || pending != 1 || pass != 2 || skipped != 1 {
		t.Errorf("counts = %d %d %d %d", fail, pending, pass, skipped)
	}
	parts := mergeParts(prChecksReply{Mergeable: "CONFLICTING", MergeState: "DIRTY", Review: "CHANGES_REQUESTED", Draft: true})
	if len(parts) != 3 || parts[0].key != "files.mergeDraft" || parts[1].key != "files.mergeConflicts" || parts[2].key != "files.mergeChanges" {
		t.Errorf("merge parts = %+v", parts)
	}
	parts = mergeParts(prChecksReply{Mergeable: "MERGEABLE", MergeState: "CLEAN", Review: "REVIEW_REQUIRED"})
	if len(parts) != 2 || parts[0].key != "files.mergeClean" || parts[1].key != "files.mergeReviewRequired" {
		t.Errorf("merge clean parts = %+v", parts)
	}
	if got := agoText(1000, 30000); got != "刚刚" {
		t.Errorf("just now = %q", got)
	}
	if got := agoText(0, 90000); got != "1 分钟前" {
		t.Errorf("minutes ago = %q", got)
	}
	if got := agoText(0, 1000*3600*2); got != "2 小时前" {
		t.Errorf("hours ago = %q", got)
	}
	if got := agoText(0, 1000*86400*3); got != "3 天前" {
		t.Errorf("days ago = %q", got)
	}
}
