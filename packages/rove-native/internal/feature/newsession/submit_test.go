package newsession

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type fakeBridge struct {
	mu      sync.Mutex
	ops     []string
	args    []map[string]any
	handler func(op string, args map[string]any) (any, error)
}

func (f *fakeBridge) do(ctx context.Context, op string, args any, out any) error {
	raw, _ := json.Marshal(args)
	var argMap map[string]any
	_ = json.Unmarshal(raw, &argMap)
	f.mu.Lock()
	f.ops = append(f.ops, op)
	f.args = append(f.args, argMap)
	f.mu.Unlock()
	res, err := f.handler(op, argMap)
	if err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	b, err := json.Marshal(res)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (f *fakeBridge) calls(op string) []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []map[string]any
	for i, o := range f.ops {
		if o == op {
			out = append(out, f.args[i])
		}
	}
	return out
}

func (f *fakeBridge) allOps() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.ops...)
}

type submitEnv struct {
	t     *testing.T
	app   *state.App
	ns    *session
	fb    *fakeBridge
	posts chan func()
}

func isolateStateFile(t *testing.T) string {
	t.Helper()
	path := t.TempDir() + "/newsession.json"
	old := stateFile
	stateFile = func() (string, error) { return path, nil }
	t.Cleanup(func() { stateFile = old })
	return path
}

func newSubmitEnv(t *testing.T, handler func(op string, args map[string]any) (any, error)) *submitEnv {
	t.Helper()
	isolateStateFile(t)
	fb := &fakeBridge{handler: handler}
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "en")
	ns := stateOf(app)
	posts := make(chan func(), 128)
	ns.request = func(ctx context.Context, op string, args any, out any) error {
		return fb.do(ctx, op, args, out)
	}
	ns.post = func(fn func()) { posts <- fn }
	ns.ctx = nil
	tr := true
	ns.engines.Set([]engineRow{{
		ID: "claude", Name: "Claude", Installed: &tr, Ready: &tr,
		AcceptsModel: &tr, EffortLevels: []string{"low", "high"},
	}})
	return &submitEnv{t: t, app: app, ns: ns, fb: fb, posts: posts}
}

func (e *submitEnv) drive(cond func() bool) {
	e.t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		select {
		case fn := <-e.posts:
			fn()
		default:
			runtime.Gosched()
		}
		if cond() {
			return
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("timed out; ops=%v busy=%v err=%q progress=%q", e.fb.allOps(), e.ns.busy.Peek(), e.ns.errMsg.Peek(), e.ns.progress.Peek())
		}
	}
}

func (e *submitEnv) idle() {
	e.t.Helper()
	e.drive(func() bool { return !e.ns.busy.Peek() && !e.ns.busyFlag })
}

func probeOK(args map[string]any) any {
	path, _ := args["path"].(string)
	cur := "main"
	git := true
	return map[string]any{
		"ok": true, "repo": path, "git": git, "branches": []string{"main", "dev"}, "current": cur,
	}
}

func addTask(app *state.App, id string) {
	rows := append(app.Tasks.Peek(), bridge.TaskRow{ID: id})
	app.Tasks.Set(rows)
}

func TestOnShownResetsEphemeralState(t *testing.T) {
	e := newSubmitEnv(t, nil)
	e.ns.prompt.Set("draft text")
	e.ns.attachments.Set([]attachment{{ID: "a1", Kind: "file", Name: "x.txt", Path: "/tmp/x.txt"}})
	e.ns.compareOn.Set(true)
	e.ns.compareIDs.Set([]string{"claude", "codex"})
	e.ns.shellOn.Set(true)
	e.ns.enginePicked.Set("codex")
	e.ns.setsPicked.Set(map[string]enginePins{"codex": {Model: "m"}})
	e.ns.ungrouped.Set(true)
	e.ns.machine.Set("dev")
	e.ns.sandbox.Set(true)
	e.ns.engineThere.Set(true)
	e.ns.remotePick.Set(remotePickState{Set: true, Ref: "acme/api"})
	e.ns.remoteBase.Set("main")
	e.ns.repoQuery.Set("q")
	e.ns.bases.Set(map[string]string{"/w/app": "dev"})
	e.ns.toClones.Set([]string{"owner/repo"})
	e.ns.advanced.Set(true)
	e.ns.uncertain = true
	e.ns.blocked.Set(true)
	e.ns.errMsg.Set("boom")
	e.ns.progress.Set("cloning")
	e.ns.pendingStartID = "p1"
	e.ns.pendingStartKey = "k"
	e.ns.onShown()
	if e.ns.prompt.Peek() != "draft text" || len(e.ns.attachments.Peek()) != 1 {
		t.Fatal("draft or attachments should survive onShown")
	}
	if e.ns.compareOn.Peek() || len(e.ns.compareIDs.Peek()) != 0 || e.ns.shellOn.Peek() || e.ns.enginePicked.Peek() != "" {
		t.Fatal("engine/compare state should reset")
	}
	if len(e.ns.setsPicked.Peek()) != 0 || e.ns.ungrouped.Peek() || e.ns.machine.Peek() != "" || e.ns.sandbox.Peek() || e.ns.engineThere.Peek() {
		t.Fatal("target state should reset")
	}
	if e.ns.remotePick.Peek().Set || e.ns.remoteBase.Peek() != "" || e.ns.repoQuery.Peek() != "" || len(e.ns.bases.Peek()) != 0 || len(e.ns.toClones.Peek()) != 0 {
		t.Fatal("repo target state should reset")
	}
	if e.ns.advanced.Peek() || e.ns.blocked.Peek() || e.ns.errMsg.Peek() != "" || e.ns.progress.Peek() != "" || e.ns.uncertain {
		t.Fatal("error/advanced state should reset")
	}
	if e.ns.pendingStartID != "" || e.ns.pendingStartKey != "" {
		t.Fatal("pending start should reset")
	}
}

func TestShellActiveOnlyLocally(t *testing.T) {
	e := newSubmitEnv(t, nil)
	e.ns.shellOn.Set(true)
	if !e.ns.shellActive() {
		t.Fatal("shell should be active locally")
	}
	e.ns.machine.Set("dev")
	if e.ns.shellActive() {
		t.Fatal("shell must not be active on a remote machine")
	}
	e.ns.machine.Set("")
	if !e.ns.shellActive() {
		t.Fatal("shell should be active again locally")
	}
}

func TestStartSpawnsOnceAndClearsDraft(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			return map[string]any{"taskIds": []string{"t-new"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-new")
	e.ns.prompt.Set("fix bug")
	e.ns.attachments.Set([]attachment{{ID: "a1", Name: "note.txt", Path: "/tmp/note.txt", Kind: ""}})
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.bases.Set(map[string]string{"/w/app": "main"})
	e.ns.enginePicked.Set("claude")
	e.ns.setsPicked.Set(map[string]enginePins{"claude": {Model: "opus", Effort: "high"}})
	e.ns.start(nil)
	e.ns.start(nil)
	e.ns.retry()
	if !e.ns.busyFlag {
		t.Fatal("expected busy flag right after start")
	}
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 {
		t.Fatalf("spawn calls = %d, want 1; ops=%v", len(spawns), e.fb.allOps())
	}
	args := spawns[0]
	if args["repo"] != "/w/app" || args["baseBranch"] != "main" {
		t.Fatalf("repo args = %#v", args)
	}
	if args["prompt"] != "fix bug\n\nfiles[0]: /tmp/note.txt" {
		t.Fatalf("prompt = %q", args["prompt"])
	}
	if args["engine"] != "claude" || args["model"] != "opus" || args["effort"] != "high" {
		t.Fatalf("engine args = %#v", args)
	}
	if _, ok := args["branch"]; ok {
		t.Fatalf("single repo worktree must not pass branch: %#v", args)
	}
	if e.ns.prompt.Peek() != "" || len(e.ns.attachments.Peek()) != 0 {
		t.Fatalf("draft not cleared: %q %v", e.ns.prompt.Peek(), e.ns.attachments.Peek())
	}
	if got := e.app.Selected.Peek(); got != "t-new" {
		t.Fatalf("selected = %q, want t-new", got)
	}
	if e.ns.savedSets["claude"].Model != "opus" || e.ns.savedSets["claude"].Effort != "high" {
		t.Fatalf("remembered set = %#v", e.ns.savedSets)
	}
	if e.ns.preferred.Peek() != "claude" {
		t.Fatalf("remembered preferred = %q", e.ns.preferred.Peek())
	}
}

func TestFailureKeepsDraftAndRetry(t *testing.T) {
	var n int
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			n++
			if n == 1 {
				return nil, &bridge.APIError{Code: "NOT_CONNECTED", Message: "bridge down", Sent: false}
			}
			return map[string]any{"taskIds": []string{"t-new"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-new")
	e.ns.prompt.Set("fix bug")
	e.ns.attachments.Set([]attachment{{ID: "a1", Name: "note.txt", Path: "/tmp/note.txt", Kind: ""}})
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.start(nil)
	e.idle()
	if e.ns.errMsg.Peek() != i18n.T("newsession.notConnected") {
		t.Fatalf("err = %q", e.ns.errMsg.Peek())
	}
	if !e.ns.retryable.Peek() || e.ns.blocked.Peek() {
		t.Fatalf("retryable=%v blocked=%v", e.ns.retryable.Peek(), e.ns.blocked.Peek())
	}
	if e.ns.prompt.Peek() != "fix bug" || len(e.ns.attachments.Peek()) != 1 {
		t.Fatalf("draft lost after failure: %q %v", e.ns.prompt.Peek(), e.ns.attachments.Peek())
	}
	if len(e.fb.calls("task.spawn")) != 1 || e.app.Selected.Peek() != "" {
		t.Fatalf("unexpected state after failure: ops=%v selected=%q", e.fb.allOps(), e.app.Selected.Peek())
	}
	e.ns.retry()
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 2 {
		t.Fatalf("spawn calls = %d, want 2", len(spawns))
	}
	if spawns[1]["prompt"] != "fix bug\n\nfiles[0]: /tmp/note.txt" {
		t.Fatalf("retry prompt = %q", spawns[1]["prompt"])
	}
	if e.ns.errMsg.Peek() != "" || e.ns.retryable.Peek() {
		t.Fatalf("error not cleared: %q %v", e.ns.errMsg.Peek(), e.ns.retryable.Peek())
	}
	if e.ns.prompt.Peek() != "" || len(e.ns.attachments.Peek()) != 0 {
		t.Fatalf("draft not cleared on success")
	}
	if e.app.Selected.Peek() != "t-new" {
		t.Fatalf("selected = %q", e.app.Selected.Peek())
	}
}

func TestUncertainBlocksFurtherStarts(t *testing.T) {
	var n int
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			n++
			if n == 1 {
				return nil, bridge.ErrLostMidway
			}
			return map[string]any{"taskIds": []string{"t-new"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-new")
	e.ns.prompt.Set("first")
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.start(nil)
	e.idle()
	if !e.ns.blocked.Peek() || e.ns.retryable.Peek() || !e.ns.uncertain {
		t.Fatalf("blocked=%v retryable=%v uncertain=%v", e.ns.blocked.Peek(), e.ns.retryable.Peek(), e.ns.uncertain)
	}
	if e.ns.errMsg.Peek() != i18n.T("newsession.uncertain") {
		t.Fatalf("err = %q", e.ns.errMsg.Peek())
	}
	if e.ns.prompt.Peek() != "first" {
		t.Fatalf("draft lost: %q", e.ns.prompt.Peek())
	}
	e.ns.start(nil)
	e.ns.retry()
	time.Sleep(20 * time.Millisecond)
	if len(e.fb.calls("task.spawn")) != 1 {
		t.Fatalf("blocked start spawned again: ops=%v", e.fb.allOps())
	}
	e.ns.onShown()
	if e.ns.blocked.Peek() || e.ns.uncertain {
		t.Fatalf("onShown did not reset block")
	}
	e.ns.start(nil)
	e.idle()
	if len(e.fb.calls("task.spawn")) != 2 || e.app.Selected.Peek() != "t-new" {
		t.Fatalf("after reopen: ops=%v selected=%q", e.fb.allOps(), e.app.Selected.Peek())
	}
}

func TestUncertainOf(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"bad result", &bridge.APIError{Code: "BAD_RESULT"}, true},
		{"partial fanout", &bridge.APIError{Code: "PARTIAL_FANOUT"}, true},
		{"not connected sent", &bridge.APIError{Code: "NOT_CONNECTED", Sent: true}, true},
		{"not connected unsent", &bridge.APIError{Code: "NOT_CONNECTED", Sent: false}, false},
		{"lost midway", bridge.ErrLostMidway, true},
		{"not connected", bridge.ErrNotConnected, false},
		{"session failed", &bridge.APIError{Code: "SESSION_FAILED"}, false},
		{"other", errors.New("boom"), false},
	}
	for _, tc := range cases {
		if got := uncertainOf(tc.err); got != tc.want {
			t.Errorf("%s: uncertainOf = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestCheckoutFailureRetryReusesTask(t *testing.T) {
	var tabs int
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.openCheckout":
			return map[string]any{"taskId": "t-open"}, nil
		case "tab.new":
			tabs++
			if tabs == 1 {
				return nil, &bridge.APIError{Code: "SESSION_FAILED", Message: "engine term exited", Sent: true}
			}
			return map[string]any{}, nil
		case "term.revive":
			return map[string]any{}, nil
		case "tab.send":
			return map[string]any{"delivered": true}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-open")
	e.ns.worktree.Set(false)
	e.ns.prompt.Set("fix bug")
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.start(nil)
	e.idle()
	if e.ns.retryable.Peek() != true || e.ns.errMsg.Peek() == "" {
		t.Fatalf("retryable=%v err=%q", e.ns.retryable.Peek(), e.ns.errMsg.Peek())
	}
	if e.ns.prompt.Peek() != "fix bug" {
		t.Fatalf("draft lost: %q", e.ns.prompt.Peek())
	}
	e.ns.retry()
	e.idle()
	if len(e.fb.calls("task.openCheckout")) != 1 {
		t.Fatalf("openCheckout repeated: %v", e.fb.allOps())
	}
	if len(e.fb.calls("tab.new")) != 1 {
		t.Fatalf("tab.new repeated: %v", e.fb.allOps())
	}
	revives := e.fb.calls("term.revive")
	if len(revives) != 1 || revives[0]["taskId"] != "t-open" || revives[0]["tabId"] != "tab-1" || revives[0]["restartExited"] != true {
		t.Fatalf("revives = %#v", revives)
	}
	sends := e.fb.calls("tab.send")
	if len(sends) != 1 || sends[0]["taskId"] != "t-open" || sends[0]["prompt"] != "fix bug" || sends[0]["tabId"] != "tab-1" {
		t.Fatalf("sends = %#v", sends)
	}
	if e.app.Selected.Peek() != "t-open" || e.ns.prompt.Peek() != "" {
		t.Fatalf("selected=%q prompt=%q", e.app.Selected.Peek(), e.ns.prompt.Peek())
	}
	oc := e.fb.calls("task.openCheckout")[0]
	if oc["repo"] != "/w/app" || oc["title"] != "fix bug" || oc["engine"] != "claude" {
		t.Fatalf("openCheckout args = %#v", oc)
	}
	tn := e.fb.calls("tab.new")[0]
	if tn["taskId"] != "t-open" || tn["kind"] != "engine" || tn["prompt"] != "fix bug" {
		t.Fatalf("tab.new args = %#v", tn)
	}
}

func TestUngroupedScratchAndValidation(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "task.openScratch":
			return map[string]any{"taskId": "t-scratch"}, nil
		case "tab.new":
			return map[string]any{}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-scratch")
	e.ns.prompt.Set("hello world")
	e.ns.start(nil)
	e.idle()
	if e.ns.errMsg.Peek() != i18n.T("newsession.needRepo") || e.ns.retryable.Peek() {
		t.Fatalf("needRepo err=%q retryable=%v", e.ns.errMsg.Peek(), e.ns.retryable.Peek())
	}
	if len(e.fb.allOps()) != 0 {
		t.Fatalf("ops ran on validation failure: %v", e.fb.allOps())
	}
	e.ns.ungrouped.Set(true)
	e.ns.start(nil)
	e.idle()
	opens := e.fb.calls("task.openScratch")
	if len(opens) != 1 || opens[0]["title"] != "hello world" || opens[0]["engine"] != "claude" {
		t.Fatalf("openScratch = %#v", opens)
	}
	tabs := e.fb.calls("tab.new")
	if len(tabs) != 1 || tabs[0]["taskId"] != "t-scratch" || tabs[0]["kind"] != "engine" || tabs[0]["prompt"] != "hello world" {
		t.Fatalf("tab.new = %#v", tabs)
	}
	if e.app.Selected.Peek() != "t-scratch" || e.ns.prompt.Peek() != "" {
		t.Fatalf("selected=%q prompt=%q", e.app.Selected.Peek(), e.ns.prompt.Peek())
	}
}

func TestShellFlow(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			return map[string]any{"taskIds": []string{"t-shell"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-shell")
	e.ns.shellOn.Set(true)
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.start(nil)
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 || spawns[0]["shell"] != true || spawns[0]["repo"] != "/w/app" {
		t.Fatalf("shell spawn = %#v", spawns)
	}
	if _, ok := spawns[0]["prompt"]; ok {
		t.Fatalf("shell without command passed prompt: %#v", spawns[0])
	}
	if spawns[0]["title"] != i18n.T("newsession.shell") {
		t.Fatalf("shell title = %v", spawns[0]["title"])
	}
}

func TestShellUngroupedAndMultiline(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "task.openScratch":
			return map[string]any{"taskId": "t-sh"}, nil
		case "tab.new":
			return map[string]any{}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-sh")
	e.ns.shellOn.Set(true)
	e.ns.ungrouped.Set(true)
	e.ns.prompt.Set("echo hi")
	e.ns.start(nil)
	e.idle()
	tabs := e.fb.calls("tab.new")
	if len(tabs) != 1 || tabs[0]["kind"] != "shell" || tabs[0]["own"] != true || tabs[0]["type"] != "echo hi" {
		t.Fatalf("shell tab = %#v", tabs)
	}
	if e.app.Selected.Peek() != "t-sh" {
		t.Fatalf("selected = %q", e.app.Selected.Peek())
	}
	e.ns.prompt.Set("echo hi\necho bye")
	e.ns.start(nil)
	e.idle()
	if e.ns.errMsg.Peek() != i18n.T("newsession.shellOneLine") || e.ns.retryable.Peek() {
		t.Fatalf("multiline err=%q retryable=%v", e.ns.errMsg.Peek(), e.ns.retryable.Peek())
	}
}

func TestRemoteSpawnAndProblem(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "task.spawn":
			return map[string]any{"taskIds": []string{"t-remote"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-remote")
	tr := true
	e.ns.machine.Set("dev")
	e.ns.engineThere.Set(true)
	e.ns.machines.Set([]machineRow{{Alias: "dev", HostLabel: "dev-box", State: "online"}})
	e.ns.remoteEngines.Set(map[string][]remoteEngine{"dev": {{ID: "claude", Name: "Claude", Installed: &tr}}})
	e.ns.remotePick.Set(remotePickState{Set: true, Ref: "owner/repo", Clone: true})
	e.ns.repoLists.Set(map[string]remoteRepoList{"dev": {Loaded: true, Repos: []remoteRepo{{ID: "owner/repo"}}}})
	e.ns.enginePicked.Set("claude")
	e.ns.prompt.Set("hello remote")
	e.ns.start(nil)
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 {
		t.Fatalf("spawns = %d ops=%v", len(spawns), e.fb.allOps())
	}
	args := spawns[0]
	if args["machine"] != "dev" || args["repo"] != "owner/repo" || args["clone"] != true || args["engineThere"] != true {
		t.Fatalf("remote args = %#v", args)
	}
	if args["prompt"] != "hello remote" || args["engine"] != "claude" {
		t.Fatalf("remote args = %#v", args)
	}
	if _, ok := args["background"]; ok {
		t.Fatalf("engineThere must not run background: %#v", args)
	}
	if e.app.Selected.Peek() != "t-remote" {
		t.Fatalf("selected = %q", e.app.Selected.Peek())
	}
}

func TestRemoteCheckoutAndOfflineProblem(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(map[string]any{"path": "/srv/repo"}), nil
		case "task.spawn":
			return map[string]any{"taskIds": []string{"t-remote"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-remote")
	ptr := "/srv/repo"
	e.ns.worktree.Set(false)
	e.ns.machine.Set("dev")
	e.ns.machines.Set([]machineRow{{Alias: "dev", State: "online"}})
	e.ns.remotePick.Set(remotePickState{Set: true, Ref: "owner/repo"})
	e.ns.repoLists.Set(map[string]remoteRepoList{"dev": {Loaded: true, Repos: []remoteRepo{{ID: "owner/repo", Primary: &ptr}}}})
	e.ns.probes.Set(map[string]probeResult{"dev\x00/srv/repo": {OK: true, Repo: "/srv/repo"}})
	e.ns.enginePicked.Set("claude")
	e.ns.prompt.Set("in place")
	e.ns.start(nil)
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 || spawns[0]["repo"] != "/srv/repo" || spawns[0]["noWorktree"] != true || spawns[0]["machine"] != "dev" {
		t.Fatalf("remote in place = %#v", spawns)
	}
	if _, ok := spawns[0]["baseBranch"]; ok {
		t.Fatalf("in-place remote passed baseBranch: %#v", spawns[0])
	}

	e3 := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "task.spawn":
			return map[string]any{"taskIds": []string{"t-remote"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e3.app, "t-remote")
	e3.ns.machine.Set("dev")
	e3.ns.machines.Set([]machineRow{{Alias: "dev", State: "online"}})
	e3.ns.remotePick.Set(remotePickState{Set: true, Ref: "owner/repo"})
	e3.ns.repoLists.Set(map[string]remoteRepoList{"dev": {Loaded: true, Repos: []remoteRepo{{ID: "owner/repo", Primary: new("/srv/repo")}}}})
	e3.ns.remoteBase.Set("main")
	e3.ns.probes.Set(map[string]probeResult{"dev\x00/srv/repo": {OK: true, Repo: "/srv/repo"}})
	e3.ns.enginePicked.Set("claude")
	e3.ns.prompt.Set("worktree there")
	e3.ns.start(nil)
	e3.idle()
	worktree := e3.fb.calls("task.spawn")
	if len(worktree) != 1 || worktree[0]["repo"] != "owner/repo" || worktree[0]["baseBranch"] != "main" {
		t.Fatalf("remote worktree = %#v", worktree)
	}
	if _, ok := worktree[0]["noWorktree"]; ok {
		t.Fatalf("worktree-on remote passed noWorktree: %#v", worktree[0])
	}

	e2 := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	e2.ns.machine.Set("dev")
	e2.ns.remotePick.Set(remotePickState{Set: true, Ref: "owner/repo"})
	e2.ns.repoLists.Set(map[string]remoteRepoList{"dev": {Loaded: true, Reason: "offline"}})
	e2.ns.prompt.Set("hello")
	e2.ns.start(nil)
	e2.idle()
	wantOffline := strings.Replace(i18n.T("newsession.remoteOffline"), "%s", "dev", 1)
	if e2.ns.errMsg.Peek() != wantOffline || e2.ns.retryable.Peek() {
		t.Fatalf("offline err=%q retryable=%v", e2.ns.errMsg.Peek(), e2.ns.retryable.Peek())
	}
	if len(e2.fb.allOps()) != 0 {
		t.Fatalf("ops ran offline: %v", e2.fb.allOps())
	}
}

func TestScheduledStartClearsAndCloses(t *testing.T) {
	at := time.Date(2026, 12, 26, 22, 30, 0, 0, time.UTC)
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			return map[string]any{"pendingStartId": "p1"}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	e.app.Page.Set("new-session")
	e.ns.prompt.Set("later task")
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.enginePicked.Set("claude")
	e.ns.start(&at)
	e.idle()
	spawns := e.fb.calls("task.spawn")
	if len(spawns) != 1 {
		t.Fatalf("spawns = %d ops=%v", len(spawns), e.fb.allOps())
	}
	args := spawns[0]
	if args["scheduleAt"] != "2026-12-26T22:30:00.000Z" || args["schedulePrompt"] != "later task" || args["title"] != "later task" {
		t.Fatalf("scheduled args = %#v", args)
	}
	if _, ok := args["prompt"]; ok {
		t.Fatalf("scheduled args passed prompt: %#v", args)
	}
	if len(e.fb.calls("pendingStart.list")) != 0 {
		t.Fatalf("scheduled start polled pending list")
	}
	if e.ns.prompt.Peek() != "" || e.ns.blocked.Peek() || e.ns.retryable.Peek() {
		t.Fatalf("prompt=%q blocked=%v retryable=%v", e.ns.prompt.Peek(), e.ns.blocked.Peek(), e.ns.retryable.Peek())
	}
	if e.app.Page.Peek() != "" {
		t.Fatalf("page = %q, want closed", e.app.Page.Peek())
	}
}

func TestPendingStartPollsUntilStarted(t *testing.T) {
	var polls int
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.probe":
			return probeOK(args), nil
		case "task.spawn":
			return map[string]any{"pendingStartId": "p1"}, nil
		case "pendingStart.list":
			polls++
			return map[string]any{"started": map[string]string{"p1": "t-pending"}}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-pending")
	e.ns.prompt.Set("pending task")
	e.ns.repoPicked.Set([]string{"/w/app"})
	e.ns.start(nil)
	e.idle()
	if polls != 1 {
		t.Fatalf("polls = %d", polls)
	}
	if e.app.Selected.Peek() != "t-pending" || e.ns.prompt.Peek() != "" {
		t.Fatalf("selected=%q prompt=%q", e.app.Selected.Peek(), e.ns.prompt.Peek())
	}
}

func TestCloneFirstThenCheckout(t *testing.T) {
	e := newSubmitEnv(t, func(op string, args map[string]any) (any, error) {
		switch op {
		case "repo.clone":
			return map[string]any{"path": "/w/cloned"}, nil
		case "repo.probe":
			return probeOK(map[string]any{"path": "/w/cloned"}), nil
		case "task.openCheckout":
			return map[string]any{"taskId": "t-clone"}, nil
		case "tab.new":
			return map[string]any{}, nil
		}
		return nil, fmt.Errorf("unexpected op %s", op)
	})
	addTask(e.app, "t-clone")
	e.ns.worktree.Set(false)
	e.ns.toClones.Set([]string{"owner/repo"})
	e.ns.prompt.Set("clone bug")
	e.ns.enginePicked.Set("claude")
	e.ns.start(nil)
	e.idle()
	clones := e.fb.calls("repo.clone")
	if len(clones) != 1 || clones[0]["url"] != "owner/repo" {
		t.Fatalf("clones = %#v", clones)
	}
	probes := e.fb.calls("repo.probe")
	if len(probes) == 0 || probes[0]["path"] != "/w/cloned" {
		t.Fatalf("probes = %#v", probes)
	}
	opens := e.fb.calls("task.openCheckout")
	if len(opens) != 1 || opens[0]["repo"] != "/w/cloned" || opens[0]["title"] != "clone bug" {
		t.Fatalf("openCheckout = %#v", opens)
	}
	if e.app.Selected.Peek() != "t-clone" || e.ns.prompt.Peek() != "" {
		t.Fatalf("selected=%q prompt=%q", e.app.Selected.Peek(), e.ns.prompt.Peek())
	}
	if got := e.ns.repoPicked.Peek(); len(got) != 1 || got[0] != "/w/cloned" {
		t.Fatalf("repoPicked = %v", got)
	}
}
