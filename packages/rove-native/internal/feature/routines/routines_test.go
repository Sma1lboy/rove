package routines

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func newTestModel(t *testing.T, request func(context.Context, string, any, any) error) *Model {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1"}, "zh")
	m := newModel(app)
	if request == nil {
		request = func(context.Context, string, any, any) error { return errors.New("unexpected") }
	}
	m.request = request
	m.post = func(fn func()) { fn() }
	m.noFetch = true
	t.Cleanup(func() { app.Close() })
	return m
}

func waitIdle(t *testing.T, m *Model, key string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for m.inFlightNow(key) && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if m.inFlightNow(key) {
		t.Fatalf("%s stayed in flight", key)
	}
}

func TestWhenTextLocal(t *testing.T) {
	now := time.Date(2026, 3, 4, 10, 0, 0, 0, time.Local)
	if got := whenText(now, now.Add(-10*time.Second).Format(time.RFC3339)); got != "刚刚" {
		t.Fatalf("justNow = %q", got)
	}
	if got := whenText(now, now.Add(5*time.Minute).Format(time.RFC3339)); got != "5 分钟后" {
		t.Fatalf("inMinutes = %q", got)
	}
	if got := whenText(now, now.Add(-3*time.Hour).Format(time.RFC3339)); got != "3 小时前" {
		t.Fatalf("hoursAgo = %q", got)
	}
	far := time.Date(2026, 3, 9, 9, 30, 0, 0, time.Local)
	if got := whenText(now, far.Format(time.RFC3339)); got != "3月9日" {
		t.Fatalf("far = %q", got)
	}
	if got := whenText(now, ""); got != "—" {
		t.Fatalf("empty = %q", got)
	}
}

func TestScheduleRoundTrip(t *testing.T) {
	cases := []SchedulePick{
		{Kind: "weekdays", Time: "09:00"},
		{Kind: "daily", Time: "07:30"},
		{Kind: "weekly", Days: []int{1, 3, 5}, Time: "18:15"},
		{Kind: "monthly", Day: 12, Time: "06:00"},
		{Kind: "interval", Unit: "minute", Every: 15},
		{Kind: "interval", Unit: "hour", Every: 2},
	}
	for _, want := range cases {
		expr := writeSchedule(want)
		if !cronShapeValid(expr) {
			t.Fatalf("%+v -> invalid cron %q", want, expr)
		}
		got := readSchedule(expr)
		if got == nil {
			t.Fatalf("%+v -> %q not read back", want, expr)
		}
		if got.Kind != want.Kind || got.Time != want.Time || got.Day != want.Day || got.Unit != want.Unit || got.Every != want.Every {
			t.Fatalf("%+v -> %q -> %+v", want, expr, got)
		}
		if len(want.Days) > 0 && len(got.Days) != len(want.Days) {
			t.Fatalf("days %+v -> %q -> %+v", want, expr, got)
		}
		if describeSchedule(expr) == "" {
			t.Fatalf("describe %q empty", expr)
		}
	}
	if cronShapeValid("bad") || cronShapeValid("0 9 * *") || cronShapeValid("0 9 * * MON-FRI extra") {
		t.Fatal("invalid cron accepted")
	}
	if readSchedule("0 9 * * MON-FRI") == nil || writeSchedule(*readSchedule("0 9 * * MON-FRI")) != "0 9 * * MON-FRI" {
		t.Fatal("weekdays cron mismatch")
	}
}

func TestSectionsFilterAndLook(t *testing.T) {
	rep := RoutinesReply{
		Automations: []Automation{
			{ID: "a", Name: "needs", Enabled: true},
			{ID: "b", Name: "active", Enabled: true, Schedule: "0 9 * * *"},
			{ID: "c", Name: "paused", Enabled: false, EventTriggers: []EventTrigger{{Kind: "ci_failed"}}},
		},
		LastRunStatus: map[string]string{"a": "dispatch_failed"},
	}
	secs := Sections(rep, 0)
	if len(secs[0].Rows) != 1 || secs[0].Rows[0].ID != "a" || len(secs[1].Rows) != 1 || len(secs[2].Rows) != 1 {
		t.Fatalf("sections = %+v", secs)
	}
	if got := Sections(rep, 2); len(got[0].Rows)+len(got[1].Rows)+len(got[2].Rows) != 1 || got[2].Rows[0].ID != "c" {
		t.Fatalf("event filter = %+v", got)
	}
	if RoutineLook("dispatch_failed", true) != "error" || RoutineLook("skipped_unavailable", true) != "waiting" ||
		RoutineLook("", true) != "idle" || RoutineLook("dispatched", true) != "done" || RoutineLook("dispatched", false) != "idle" {
		t.Fatal("look mapping")
	}
	if !RoutineNeedsYou(rep, "a") || RoutineNeedsYou(rep, "b") {
		t.Fatal("needs you mapping")
	}
}

func TestRunsOutcomeFilterGroup(t *testing.T) {
	runs := []Run{
		{ID: "1", RunNumber: 1, Status: "dispatched", At: "2026-03-04T09:00:00Z", Response: &RunResponse{Text: "ok", At: "2026-03-04T09:01:00Z"}},
		{ID: "2", RunNumber: 2, Status: "dispatched", At: "2026-03-04T10:00:00Z", Response: &RunResponse{Text: "ok", At: "2026-03-04T10:01:00Z"}},
		{ID: "3", RunNumber: 3, Status: "dispatch_failed", At: "2026-03-05T09:00:00Z", Error: "boom"},
	}
	ordered := FilterRuns(runs, "")
	if ordered[0].ID != "3" || ordered[1].ID != "2" || ordered[2].ID != "1" {
		t.Fatalf("order = %+v", ordered)
	}
	if OutcomeOf(runs[0]) != "ok" || OutcomeOf(runs[2]) != "failed" {
		t.Fatal("outcome")
	}
	failed := FilterRuns(runs, "failed")
	if len(failed) != 1 || failed[0].ID != "3" {
		t.Fatalf("failed = %+v", failed)
	}
	groups := GroupRuns(FilterRuns(runs, ""))
	if len(groups) != 2 || len(groups[0].Runs) != 1 || len(groups[1].Runs) != 2 {
		t.Fatalf("groups = %+v", groups)
	}
	if got := responseDisplay(`{"a":1}`); got != "{\n  \"a\": 1\n}" {
		t.Fatalf("responseDisplay = %q", got)
	}
	summary, _ := runErrorText(`failed: {"error":{"code":"E1","message":"nope"}}`)
	if summary != "failed — E1: nope" {
		t.Fatalf("summary = %q", summary)
	}
}

func TestWeekdayDayClockLocalized(t *testing.T) {
	at := time.Date(2026, 12, 21, 9, 0, 0, 0, time.Local)
	prev := i18n.Current()
	defer i18n.Set(prev)
	i18n.Set("zh")
	if got := weekdayDayClock(at, false); got != "12月21日 周一 09:00" {
		t.Fatalf("zh weekday clock = %q", got)
	}
	i18n.Set("en")
	if got := weekdayDayClock(at, false); got != "Mon, Dec 21 at 09:00" {
		t.Fatalf("en weekday clock = %q", got)
	}
}

func TestDraftValidationAndArgs(t *testing.T) {
	m := newTestModel(t, nil)
	m.app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "Work", Label: "Work", Repo: "/r/app"}, {ID: "t2", Label: "Other", Repo: "/r/other"}})
	m.OpenCreate()
	if m.FormRepo.Peek() != "" {
		t.Fatalf("default repo = %q", m.FormRepo.Peek())
	}
	m.FormName.Set("Audit")
	m.FormPrompt.Set("Check deps")
	m.FormRepo.Set("/r/app")
	m.FormTargetTask.Set("t1")
	m.FormTargetTab.Set("bad tab")
	if got := m.draftProblem(); got != "routines.missingTargetTab" {
		t.Fatalf("problem = %q", got)
	}
	if got := m.formProblemTracked(); got != "routines.missingTargetTab" {
		t.Fatalf("tracked problem = %q", got)
	}
	m.FormTargetTab.Set("tab-2")
	if got := m.draftProblem(); got != "" {
		t.Fatalf("problem = %q", got)
	}
	args := m.createArgs()
	if args["repo"] != "/r/app" || args["schedule"] != "0 9 * * MON-FRI" || args["targetTask"] != "t1" || args["targetTab"] != "tab-2" {
		t.Fatalf("create args = %+v", args)
	}
	if _, ok := args["engine"]; ok {
		t.Fatalf("engine should be omitted: %+v", args)
	}
	m.FormEngine.Set("claude")
	m.FormModel.Set("sonnet")
	m.FormEffort.Set("high")
	args = m.createArgs()
	if args["engine"] != "claude" || args["model"] != "sonnet" || args["effort"] != "high" {
		t.Fatalf("engine args = %+v", args)
	}
	m.FormMode.Set("event")
	m.FormEventKind.Set("ci_failed")
	m.FormEventFilter.Set("main")
	args = m.createArgs()
	if args["event"] != "ci_failed" || args["eventBranch"] != "main" {
		t.Fatalf("event args = %+v", args)
	}
	if _, ok := args["schedule"]; ok {
		t.Fatalf("event should not send schedule: %+v", args)
	}
	web := eventArgs("webhook", "issues.opened")
	if web["eventName"] != "issues" || web["eventAction"] != "opened" {
		t.Fatalf("webhook args = %+v", web)
	}
	if got := eventArgs("local", "deploy.done"); got["eventName"] != "deploy.done" {
		t.Fatalf("local args = %+v", got)
	}
}

func TestEditArgsAndEngineChange(t *testing.T) {
	m := newTestModel(t, nil)
	auto := Automation{ID: "r1", Name: "Old", Prompt: "p", Schedule: "0 9 * * MON-FRI", Vendor: "claude", Model: "sonnet"}
	m.List.Set(RoutinesReply{Automations: []Automation{auto}})
	m.OpenEdit(auto)
	m.FormName.Set("New")
	m.FormPrompt.Set("do more")
	m.FormTime.Set("08:30")
	m.FormKind.Set("daily")
	m.setScheduleFromPick()
	args := m.editArgs("r1", auto)
	if args["name"] != "New" || args["prompt"] != "do more" || args["schedule"] != "30 8 * * *" {
		t.Fatalf("edit args = %+v", args)
	}
	if engineFieldsChanged(auto, auto.Vendor, auto.Model, auto.ModelEffort, auto.Vendor, auto.Model, auto.ModelEffort) {
		t.Fatal("unchanged engine flagged")
	}
	if !engineFieldsChanged(auto, auto.Vendor, auto.Model, auto.ModelEffort, "codex", auto.Model, auto.ModelEffort) {
		t.Fatal("engine change not flagged")
	}
	if engineFieldsChanged(auto, "", "", "", "", "", "") {
		t.Fatal("empty engine should not flag")
	}
}

func TestToggleEnabledDedupeAndRollback(t *testing.T) {
	var mu sync.Mutex
	var calls []string
	started := make(chan struct{}, 4)
	release := make(chan struct{})
	fail := true
	m := newTestModel(t, func(_ context.Context, op string, args any, _ any) error {
		mu.Lock()
		calls = append(calls, op)
		f := fail
		mu.Unlock()
		started <- struct{}{}
		<-release
		if f {
			return errors.New("boom")
		}
		return nil
	})
	auto := Automation{ID: "r1", Name: "Audit", Enabled: true}
	m.List.Set(RoutinesReply{Automations: []Automation{auto}})
	m.Selected.Set("r1")
	m.ToggleEnabled("r1")
	<-started
	if cur, _ := m.routineByID("r1"); cur.Enabled {
		t.Fatal("optimistic disable not applied")
	}
	m.ToggleEnabled("r1")
	release <- struct{}{}
	waitIdle(t, m, "toggle:r1")
	mu.Lock()
	n := len(calls)
	mu.Unlock()
	if n != 1 {
		t.Fatalf("calls = %d, want 1", n)
	}
	if cur, _ := m.routineByID("r1"); !cur.Enabled {
		t.Fatal("failed toggle did not roll back")
	}
	if m.Notice.Peek() == "" {
		t.Fatal("error notice missing")
	}
	mu.Lock()
	fail = false
	mu.Unlock()
	m.ToggleEnabled("r1")
	<-started
	release <- struct{}{}
	waitIdle(t, m, "toggle:r1")
	if cur, _ := m.routineByID("r1"); cur.Enabled {
		t.Fatal("successful toggle lost")
	}
}

func TestRunNowDeleteDedupe(t *testing.T) {
	var mu sync.Mutex
	var ops []string
	started := make(chan struct{}, 4)
	release := make(chan struct{})
	failDelete := true
	m := newTestModel(t, func(_ context.Context, op string, args any, out any) error {
		mu.Lock()
		ops = append(ops, op)
		fd := failDelete
		mu.Unlock()
		started <- struct{}{}
		<-release
		if op == "routine.delete" && fd {
			return errors.New("nope")
		}
		if op == "routine.runNow" && out != nil {
			raw, _ := json.Marshal(map[string]any{"status": "dispatched"})
			return json.Unmarshal(raw, out)
		}
		return nil
	})
	auto := Automation{ID: "r1", Name: "Audit", Enabled: true}
	m.List.Set(RoutinesReply{Automations: []Automation{auto}})
	m.Selected.Set("r1")
	m.RunNow("r1")
	<-started
	m.RunNow("r1")
	release <- struct{}{}
	waitIdle(t, m, "run:r1")
	mu.Lock()
	if len(ops) != 1 || ops[0] != "routine.runNow" {
		t.Fatalf("run ops = %v", ops)
	}
	mu.Unlock()
	if got := m.Notice.Peek(); !strings.Contains(got, "已交给会话") {
		t.Fatalf("notice = %q", got)
	}
	m.RequestDelete()
	if !m.DeleteOpen.Peek() {
		t.Fatal("delete confirm not open")
	}
	m.DeleteCurrent()
	<-started
	m.DeleteCurrent()
	release <- struct{}{}
	waitIdle(t, m, "delete:r1")
	if m.Selected.Peek() != "r1" {
		t.Fatalf("failed delete cleared selection")
	}
	if m.DeleteOpen.Peek() {
		t.Fatal("dialog stayed open after delete attempt")
	}
	mu.Lock()
	failDelete = false
	mu.Unlock()
	m.DeleteCurrent()
	<-started
	release <- struct{}{}
	waitIdle(t, m, "delete:r1")
	if m.Selected.Peek() != "" {
		t.Fatalf("selection = %q", m.Selected.Peek())
	}
}

func TestSaveEngineArgsAndPicker(t *testing.T) {
	var got map[string]any
	m := newTestModel(t, func(_ context.Context, op string, args any, _ any) error {
		got = args.(map[string]any)
		return nil
	})
	auto := Automation{ID: "r1", Name: "Audit", Repo: "/r/app", Vendor: "claude", Model: "sonnet"}
	m.List.Set(RoutinesReply{Automations: []Automation{auto}, DefaultTaskVendor: "claude"})
	m.Engines.Set([]Engine{{ID: "claude", Name: "Claude", Models: []EngineModel{{ID: "sonnet", Label: "Sonnet"}}}, {ID: "codex", Name: "Codex"}})
	m.Selected.Set("r1")
	m.OpenEnginePicker(auto)
	m.PickEngine.Set("codex")
	m.PickModel.Set("")
	m.PickEffort.Set("")
	m.SaveEngineFromPicker()
	waitIdle(t, m, "engine:r1")
	if got["engine"] != "codex" || got["model"] != "" || got["effort"] != "" || got["id"] != "r1" {
		t.Fatalf("setEngine args = %+v", got)
	}
	if m.EnginePickOpen.Peek() {
		t.Fatal("picker stayed open")
	}
}

func TestFilterSelectionAndPreviewError(t *testing.T) {
	m := newTestModel(t, nil)
	rep := RoutinesReply{Automations: []Automation{
		{ID: "s", Name: "sched", Enabled: true, Schedule: "0 9 * * *"},
		{ID: "e", Name: "event", Enabled: true, EventTriggers: []EventTrigger{{Kind: "webhook"}}},
	}}
	m.List.Set(rep)
	m.Selected.Set("s")
	m.SetFilter(2)
	if m.Selected.Peek() != "e" {
		t.Fatalf("selection after filter = %q", m.Selected.Peek())
	}
	if rows := VisibleRows(rep, 1); len(rows) != 1 || rows[0].ID != "s" {
		t.Fatalf("schedule rows = %+v", rows)
	}
	m.OpenCreate()
	if prob := m.draftProblem(); prob != "routines.missingName" {
		t.Fatalf("problem = %q", prob)
	}
	m.PreviewSchedule("not a cron")
	if m.PreviewErr.Peek() == "" {
		t.Fatal("preview error missing")
	}
	if got := i18n.Peek("routines.title"); got == "" {
		t.Fatal("routine i18n missing")
	}
}
