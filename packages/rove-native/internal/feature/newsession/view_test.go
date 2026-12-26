package newsession

import (
	"context"
	"fmt"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type testHandler func(op string, args map[string]any) (any, error, bool)

type viewEnv struct {
	t   *testing.T
	app *state.App
	ns  *session
	fb  *fakeBridge
	tt  *ui.Tester
}

func newViewEnv(t *testing.T, handler testHandler) *viewEnv {
	t.Helper()
	i18n.Set("en")
	isolateStateFile(t)
	fb := &fakeBridge{}
	env := &viewEnv{t: t, fb: fb}
	fb.handler = func(op string, args map[string]any) (any, error) {
		if handler != nil {
			if res, err, handled := handler(op, args); handled {
				return res, err
			}
		}
		switch op {
		case "machines.repos":
			return map[string]any{"repos": []any{}}, nil
		case "repo.probe":
			return probeOK(args), nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	}
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "en")
	ns := stateOf(app)
	ns.request = func(ctx context.Context, op string, args any, out any) error {
		return fb.do(ctx, op, args, out)
	}
	tr := true
	ns.engines.Set([]engineRow{
		{
			ID: "claude", Name: "Claude", Installed: &tr, Ready: &tr, AcceptsModel: &tr,
			Models: []modelOption{
				{ID: "claude-sonnet-4-5-20250929", Label: "Sonnet 4.5"},
				{ID: "claude-opus-4-5-20251101", Label: "Opus 4.5"},
			},
			EffortLevels: []string{"low", "high"},
		},
		{ID: "codex", Name: "Codex", Installed: &tr, Ready: &tr},
	})
	ns.reposSaved.Set([]string{"/w/app", "/w/other"})
	ns.repoPicked.Set([]string{"/w/app"})
	ns.home.Set("/home/me")
	cur := "main"
	ns.probes.Set(map[string]probeResult{
		"/w/app": {OK: true, Repo: "/w/app", Branches: []string{"main", "dev"}, Current: &cur},
	})
	ns.enginePicked.Set("claude")
	env.app = app
	env.ns = ns
	env.tt = ui.NewTester(func() { View(app, nil) }, 1280, 820)
	env.tt.Frame()
	return env
}

func (e *viewEnv) frameUntil(cond func() bool, what string) {
	e.t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		e.tt.Frame()
		if cond() {
			return
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("timed out waiting for %s; texts=%v ops=%v err=%q", what, e.tt.Texts(), e.fb.allOps(), e.ns.errMsg.Peek())
		}
		runtime.Gosched()
	}
}

func (e *viewEnv) click(label string) {
	e.t.Helper()
	if err := e.tt.Click(label); err != nil {
		e.t.Fatalf("click %q: %v; texts=%v", label, err, e.tt.Texts())
	}
	e.tt.Frame()
}

func (e *viewEnv) clean() {
	e.t.Helper()
	if u := e.tt.Untracked(); len(u) > 0 {
		e.t.Fatalf("untracked reads: %v", u)
	}
	if w := e.tt.OwnedWrites(); len(w) > 0 {
		e.t.Fatalf("owned writes: %v", w)
	}
}

func TestViewLayoutAndDuplicateSubmit(t *testing.T) {
	gate := make(chan struct{})
	e := newViewEnv(t, func(op string, args map[string]any) (any, error, bool) {
		if op == "task.spawn" {
			<-gate
			return map[string]any{"taskIds": []string{"t-new"}}, nil, true
		}
		return nil, nil, false
	})
	addTask(e.app, "t-new")
	e.ns.bases.Set(map[string]string{"/w/app": "main"})
	e.tt.Frame()
	for _, want := range []string{
		i18n.T("newsession.pageTitle"), i18n.T("newsession.tagline"),
		"app", i18n.T("newsession.worktree"), "main", "Claude",
	} {
		if !e.tt.HasText(want) {
			t.Fatalf("missing %q; texts=%v", want, e.tt.Texts())
		}
	}
	e.clean()
	_ = e.tt.Click(i18n.T("newsession.start"))
	e.tt.Frame()
	if len(e.fb.calls("task.spawn")) != 0 {
		t.Fatal("start button spawned with an empty prompt")
	}
	if err := e.tt.Focus(i18n.T("newsession.placeholder")); err != nil {
		t.Fatal(err)
	}
	e.tt.Type("fix bug")
	e.tt.Frame()
	e.tt.Key(0, ui.KeyEnter)
	if !e.ns.busy.Peek() || !e.ns.busyFlag {
		t.Fatal("expected busy right after Enter")
	}
	e.frameUntil(func() bool { return len(e.fb.calls("task.spawn")) == 1 }, "spawn started")
	e.tt.Key(0, ui.KeyEnter)
	_ = e.tt.Click(i18n.T("newsession.start"))
	e.tt.Frame()
	if len(e.fb.calls("task.spawn")) != 1 {
		t.Fatalf("duplicate submit spawned again; ops=%v", e.fb.allOps())
	}
	close(gate)
	e.frameUntil(func() bool { return e.app.Selected.Peek() == "t-new" }, "selected t-new")
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 {
		t.Fatalf("spawn calls = %d", len(spawns))
	}
	if spawns[0]["prompt"] != "fix bug" || spawns[0]["repo"] != "/w/app" || spawns[0]["baseBranch"] != "main" {
		t.Fatalf("spawn args = %#v", spawns[0])
	}
	if e.ns.prompt.Peek() != "" || e.ns.busy.Peek() {
		t.Fatalf("prompt=%q busy=%v", e.ns.prompt.Peek(), e.ns.busy.Peek())
	}
	e.clean()
}

func TestViewPreparingFailureAndRetry(t *testing.T) {
	gate := make(chan struct{})
	var mu sync.Mutex
	var n int
	e := newViewEnv(t, func(op string, args map[string]any) (any, error, bool) {
		if op != "task.spawn" {
			return nil, nil, false
		}
		mu.Lock()
		n++
		attempt := n
		mu.Unlock()
		if attempt == 1 {
			<-gate
			return nil, &bridge.APIError{Code: "NOT_CONNECTED", Message: "down", Sent: false}, true
		}
		return map[string]any{"taskIds": []string{"t-new"}}, nil, true
	})
	addTask(e.app, "t-new")
	if err := e.tt.Focus(i18n.T("newsession.placeholder")); err != nil {
		t.Fatal(err)
	}
	e.tt.Type("slow task")
	e.tt.Frame()
	e.tt.Key(0, ui.KeyEnter)
	e.frameUntil(func() bool { return e.ns.starting.Peek() }, "starting view")
	e.tt.Advance(400 * time.Millisecond)
	if !e.ns.preparing.Peek() {
		t.Fatal("preparing view not shown after 350ms")
	}
	if !e.tt.HasText(i18n.T("newsession.preparing")) {
		t.Fatalf("preparing text missing; texts=%v", e.tt.Texts())
	}
	if !e.tt.HasText("slow task") {
		t.Fatalf("prompt first line missing in preparing view; texts=%v", e.tt.Texts())
	}
	close(gate)
	e.frameUntil(func() bool { return e.ns.errMsg.Peek() != "" && !e.ns.busy.Peek() }, "failure note")
	if e.ns.preparing.Peek() || e.ns.opening.Peek() {
		t.Fatal("preparing view should be gone after failure")
	}
	if !e.tt.HasText(i18n.T("newsession.notConnected")) || !e.tt.HasText(i18n.T("newsession.retry")) {
		t.Fatalf("error/retry missing; texts=%v", e.tt.Texts())
	}
	if e.ns.prompt.Peek() != "slow task" {
		t.Fatalf("draft lost: %q", e.ns.prompt.Peek())
	}
	e.click(i18n.T("newsession.retry"))
	e.frameUntil(func() bool { return e.app.Selected.Peek() == "t-new" }, "retry selects t-new")
	mu.Lock()
	got := n
	mu.Unlock()
	if got != 2 {
		t.Fatalf("spawn attempts = %d, want 2", got)
	}
	if e.ns.prompt.Peek() != "" || e.ns.errMsg.Peek() != "" {
		t.Fatalf("prompt=%q err=%q", e.ns.prompt.Peek(), e.ns.errMsg.Peek())
	}
	e.clean()
}

func TestViewRepoMenuNativePickerAndFolderBrowser(t *testing.T) {
	e := newViewEnv(t, func(op string, args map[string]any) (any, error, bool) {
		if op == "fs.subdirs" {
			base := "/home/me"
			return map[string]any{"base": base, "home": base, "names": []string{"proj"}, "git": []string{"proj"}}, nil, true
		}
		return nil, nil, false
	})
	e.click("app")
	if !e.tt.HasText(i18n.T("newsession.openFolder")) {
		t.Fatalf("repo menu not open; texts=%v", e.tt.Texts())
	}
	e.click("other")
	e.frameUntil(func() bool { return len(e.ns.repoPicked.Peek()) == 1 && e.ns.repoPicked.Peek()[0] == "/w/other" }, "picked other")
	if !e.tt.HasText("other") {
		t.Fatalf("chip label did not update; texts=%v", e.tt.Texts())
	}
	e.click("other")
	e.click(i18n.T("newsession.noFolder"))
	e.frameUntil(func() bool { return e.ns.ungrouped.Peek() }, "no folder picked")
	if e.tt.HasText("main") {
		t.Fatalf("branch chip should hide for No folder; texts=%v", e.tt.Texts())
	}
	e.ns.pickFolder = nil
	e.click(i18n.T("newsession.chooseFolder"))
	e.click(i18n.T("newsession.openFolder"))
	e.frameUntil(func() bool { return e.tt.HasText("proj/ · git") }, "folder browser listing")
	e.click(sprintfUse("me"))
	e.frameUntil(func() bool {
		got := e.ns.repoPicked.Peek()
		return len(got) == 1 && got[0] == "/home/me" && !e.ns.ungrouped.Peek()
	}, "folder browser pick")
	e.frameUntil(func() bool { return e.tt.HasText("me") }, "browser chip label")
	if e.fb.calls("fs.subdirs") == nil {
		t.Fatal("folder browser never requested fs.subdirs")
	}

	e.ns.pickFolder = func(title, start string) (string, error) { return "/w/native", nil }
	e.click("me")
	e.click(i18n.T("newsession.openFolder"))
	e.frameUntil(func() bool {
		got := e.ns.repoPicked.Peek()
		return len(got) == 1 && got[0] == "/w/native"
	}, "native picker result")
	e.frameUntil(func() bool { return e.tt.HasText("native") }, "native chip label")
	e.clean()
}

func TestViewEngineMenuModelEffortCompare(t *testing.T) {
	e := newViewEnv(t, nil)
	e.click("Claude")
	e.click(i18n.T("newsession.model") + " · " + i18n.T("newsession.default"))
	e.click("Sonnet 4.5")
	e.frameUntil(func() bool { return e.ns.setsPicked.Peek()["claude"].Model == "claude-sonnet-4-5-20250929" }, "model picked")
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Advance(200 * time.Millisecond)
	e.tt.Frame()
	if !e.tt.HasText("Claude · Sonnet 4.5") {
		t.Fatalf("chip model label missing; texts=%v", e.tt.Texts())
	}
	e.click("Claude · Sonnet 4.5")
	e.click(i18n.T("newsession.effort") + " · " + i18n.T("newsession.default"))
	e.click("high")
	e.frameUntil(func() bool { return e.ns.setsPicked.Peek()["claude"].Effort == "high" }, "effort picked")
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Advance(200 * time.Millisecond)
	e.tt.Frame()
	if !e.tt.HasText("Claude · Sonnet 4.5 · high") {
		t.Fatalf("chip effort label missing; texts=%v", e.tt.Texts())
	}
	e.click("Claude · Sonnet 4.5 · high")
	e.click(i18n.T("newsession.compareEngines"))
	e.click("Codex")
	e.frameUntil(func() bool { return e.ns.compareOn.Peek() && len(e.ns.compareIDs.Peek()) == 2 }, "compare on")
	if !e.tt.HasText(fmt.Sprintf(i18n.T("newsession.startsCount"), 2)) {
		t.Fatalf("starts count missing; texts=%v", e.tt.Texts())
	}
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Advance(200 * time.Millisecond)
	e.tt.Frame()
	if !e.tt.HasText("Claude + Codex") {
		t.Fatalf("chip compare label missing; texts=%v", e.tt.Texts())
	}
	e.click("Claude + Codex")
	e.click(i18n.T("newsession.oneEngine"))
	if e.ns.compareOn.Peek() {
		t.Fatal("compare should turn off")
	}
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Advance(200 * time.Millisecond)
	e.tt.Frame()
	e.clean()
}

func TestViewAdvancedMachineAndLater(t *testing.T) {
	var mu sync.Mutex
	var schedule []map[string]any
	e := newViewEnv(t, func(op string, args map[string]any) (any, error, bool) {
		switch op {
		case "task.spawn":
			if args["scheduleAt"] != nil {
				mu.Lock()
				schedule = append(schedule, args)
				mu.Unlock()
				return map[string]any{"pendingStartId": "p1"}, nil, true
			}
			return map[string]any{"taskIds": []string{"t-x"}}, nil, true
		case "machines.engines":
			return map[string]any{"engines": []any{}}, nil, true
		}
		return nil, nil, false
	})
	tr := true
	e.ns.machines.Set([]machineRow{{Alias: "dev", HostLabel: "dev-box", State: "online"}})
	e.ns.remoteEngines.Set(map[string][]remoteEngine{"dev": {{ID: "claude", Name: "Claude", Installed: &tr}}})
	e.ns.repoLists.Set(map[string]remoteRepoList{
		"local": {Loaded: true, Repos: []remoteRepo{{ID: "/w/app", Primary: new("/w/app")}}},
		"dev":   {Loaded: true, Repos: []remoteRepo{{ID: "/srv/app", Primary: new("/srv/app")}}},
	})
	e.clean()
	e.click(i18n.T("newsession.advanced"))
	machineLabel := i18n.T("newsession.thisMachine")
	if !e.tt.HasText(machineLabel) {
		t.Fatalf("machine chip missing; texts=%v", e.tt.Texts())
	}
	e.click(machineLabel)
	e.click("dev-box")
	e.frameUntil(func() bool { return e.ns.machine.Peek() == "dev" }, "machine switched")
	if !e.tt.HasText("dev-box") {
		t.Fatalf("machine chip not updated; texts=%v", e.tt.Texts())
	}
	if !e.tt.HasText(i18n.T("newsession.agentHere")) {
		t.Fatalf("agent place chip missing; texts=%v", e.tt.Texts())
	}
	if e.tt.HasText(i18n.T("newsession.more")) {
		t.Fatalf("schedule should be hidden on remote; texts=%v", e.tt.Texts())
	}
	e.click("dev-box")
	e.click(i18n.T("newsession.thisMachine"))
	e.frameUntil(func() bool { return e.ns.machine.Peek() == "" }, "machine back to local")
	e.tt.Frame()
	if !e.tt.HasText(i18n.T("newsession.more")) {
		t.Fatalf("schedule chip missing on local; texts=%v", e.tt.Texts())
	}
	e.ns.prompt.Set("later task")
	e.tt.Frame()
	e.click(i18n.T("newsession.more"))
	e.click(i18n.T("newsession.later"))
	e.tt.Type("nonsense")
	e.click(i18n.T("newsession.laterConfirm"))
	e.tt.Frame()
	if e.ns.errMsg.Peek() != i18n.T("newsession.laterBad") {
		t.Fatalf("invalid later err=%q", e.ns.errMsg.Peek())
	}
	if !e.tt.HasText(i18n.T("newsession.laterBad")) {
		t.Fatalf("laterBad note missing; texts=%v", e.tt.Texts())
	}
	mu.Lock()
	gotSchedule := len(schedule)
	mu.Unlock()
	if gotSchedule != 0 {
		t.Fatalf("invalid later scheduled: %v", schedule)
	}
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Frame()
	e.tt.Key(0, ui.KeyEscape)
	e.tt.Advance(200 * time.Millisecond)
	e.tt.Frame()
	e.click(i18n.T("newsession.more"))
	e.click(i18n.T("newsession.later"))
	e.tt.Type("22:30")
	e.click(i18n.T("newsession.laterConfirm"))
	e.frameUntil(func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(schedule) == 1
	}, "scheduled spawn")
	e.frameUntil(func() bool { return e.ns.prompt.Peek() == "" && !e.ns.busy.Peek() }, "scheduled finish")
	mu.Lock()
	sent := schedule[0]
	mu.Unlock()
	if sent["scheduleAt"] == nil || sent["schedulePrompt"] != "later task" || sent["title"] != "later task" {
		t.Fatalf("schedule args = %#v", sent)
	}
	if e.ns.prompt.Peek() != "" || e.app.Page.Peek() != "" {
		t.Fatalf("prompt=%q page=%q", e.ns.prompt.Peek(), e.app.Page.Peek())
	}
	e.clean()
}

func TestViewStoreSnapshot(t *testing.T) {
	e := newViewEnv(t, nil)
	if p := e.ns.snapshotPersisted(); p.Worktree == nil || !*p.Worktree {
		t.Fatal("worktree should default on")
	}
	e.clean()
}

func TestOpenNewSessionSeed(t *testing.T) {
	e := newViewEnv(t, nil)
	worktree := true
	feature.OpenNewSession(e.app, state.NewSessionSeed{
		Repo: "/w/other", BaseBranch: "feat/review", Prompt: "review this PR", Worktree: &worktree,
	})
	e.tt.Frame()
	if e.app.Page.Peek() != "new-session" {
		t.Fatalf("page = %q", e.app.Page.Peek())
	}
	if e.ns.prompt.Peek() != "review this PR" {
		t.Fatalf("prompt = %q", e.ns.prompt.Peek())
	}
	if got := e.ns.repoPicked.Peek(); len(got) != 1 || got[0] != "/w/other" {
		t.Fatalf("repos = %v", got)
	}
	if e.ns.bases.Peek()["/w/other"] != "feat/review" || !e.ns.worktree.Peek() {
		t.Fatalf("bases=%v worktree=%v", e.ns.bases.Peek(), e.ns.worktree.Peek())
	}
	if seed := e.app.NewSessionSeed.Peek(); seed.Repo != "" || seed.BaseBranch != "" || seed.Prompt != "" {
		t.Fatalf("seed not cleared: %+v", seed)
	}
	e.clean()
}
