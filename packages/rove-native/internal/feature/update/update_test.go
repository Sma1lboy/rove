package update

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type call struct {
	op   string
	args map[string]any
}

type fake struct {
	calls   []call
	replies map[string][]any
	errs    map[string][]error
	ticks   []func()
	opened  []string
	openErr error
}

func (f *fake) request(_ context.Context, op string, args any, out any) error {
	c := call{op: op}
	if m, ok := args.(map[string]any); ok {
		c.args = m
	}
	f.calls = append(f.calls, c)
	if errs := f.errs[op]; len(errs) > 0 {
		f.errs[op] = errs[1:]
		if errs[0] != nil {
			return errs[0]
		}
	}
	list := f.replies[op]
	if len(list) == 0 {
		return nil
	}
	f.replies[op] = list[1:]
	if out == nil {
		return nil
	}
	raw, err := json.Marshal(list[0])
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}

func (f *fake) count(op string) int {
	n := 0
	for _, c := range f.calls {
		if c.op == op {
			n++
		}
	}
	return n
}

func (f *fake) last(op string) call {
	for i := len(f.calls) - 1; i >= 0; i-- {
		if f.calls[i].op == op {
			return f.calls[i]
		}
	}
	return call{}
}

func (f *fake) fireTick(t *testing.T) {
	t.Helper()
	if len(f.ticks) == 0 {
		t.Fatal("no poll scheduled")
	}
	fn := f.ticks[0]
	f.ticks = f.ticks[1:]
	fn()
}

func testModel(t *testing.T, f *fake) (*state.App, *Model) {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1"}, "en")
	t.Cleanup(func() { app.Close() })
	if f.replies == nil {
		f.replies = map[string][]any{}
	}
	if f.errs == nil {
		f.errs = map[string][]error{}
	}
	app.Page.Set(pageID)
	m := newModel(app)
	m.request = f.request
	m.post = func(fn func()) { fn() }
	m.spawn = func(fn func()) { fn() }
	m.schedule = func(d time.Duration, fn func()) {
		if d != pollEvery {
			t.Fatalf("poll interval = %v", d)
		}
		f.ticks = append(f.ticks, fn)
	}
	m.open = func(u string) error {
		f.opened = append(f.opened, u)
		return f.openErr
	}
	return app, m
}

func i(n int) *int { return &n }

func updateAvailable() map[string]any {
	return map[string]any{
		"current": "1.0.0",
		"info":    map[string]any{"current": "1.0.0", "latest": "1.1.0", "hasUpdate": true, "channel": "latest"},
		"notes":   []any{map[string]any{"version": "1.1.0", "url": "https://example.test/r/1.1.0", "body": "- faster\n- fixes"}},
	}
}

func TestCheckUsesDefaultChannelAndLocale(t *testing.T) {
	f := &fake{replies: map[string][]any{"update.check": {updateAvailable()}}}
	_, m := testModel(t, f)
	m.Begin("zh")
	args := f.last("update.check").args
	if args["channel"] != "latest" || args["locale"] != "zh" || args["force"] != true {
		t.Fatalf("check args = %v", args)
	}
	if m.Phase.Peek() != phaseReady || !m.CanUpdate() || m.info().Latest != "1.1.0" {
		t.Fatalf("phase=%v info=%+v", m.Phase.Peek(), m.info())
	}
	if f.count("update.status") != 1 {
		t.Fatalf("status polled %d times on mount", f.count("update.status"))
	}
}

func TestCheckUsesChannelPref(t *testing.T) {
	f := &fake{replies: map[string][]any{
		"prefs.get":    {map[string]any{"prefs": map[string]any{"updateChannel": "next"}}},
		"update.check": {updateAvailable()},
	}}
	_, m := testModel(t, f)
	m.Begin("en")
	if got := f.last("update.check").args["channel"]; got != "next" {
		t.Fatalf("channel = %v", got)
	}
}

func TestCheckStates(t *testing.T) {
	cases := []struct {
		name   string
		reply  any
		err    error
		phase  phase
		update bool
	}{
		{"unreachable registry", map[string]any{"current": "1.0.0", "info": nil, "notes": []any{}}, nil, phaseUnreachable, false},
		{"request error", nil, errors.New("boom"), phaseUnreachable, false},
		{"up to date", map[string]any{"current": "1.0.0", "info": map[string]any{"current": "1.0.0", "latest": "1.0.0", "hasUpdate": false}, "notes": []any{}}, nil, phaseReady, false},
		{"source build", map[string]any{"current": "1.0.0", "info": map[string]any{"current": "1.0.0", "latest": "1.2.0", "hasUpdate": false, "source": map[string]any{"commit": "abc123"}}, "notes": []any{}}, nil, phaseReady, false},
	}
	for _, c := range cases {
		f := &fake{replies: map[string][]any{"update.check": {c.reply}}}
		if c.err != nil {
			f.errs = map[string][]error{"update.check": {c.err}}
		}
		_, m := testModel(t, f)
		m.Begin("en")
		if m.Phase.Peek() != c.phase || m.CanUpdate() != c.update {
			t.Fatalf("%s: phase=%v canUpdate=%v", c.name, m.Phase.Peek(), m.CanUpdate())
		}
	}
}

func TestRetryChecksAgain(t *testing.T) {
	f := &fake{
		errs:    map[string][]error{"update.check": {errors.New("offline")}},
		replies: map[string][]any{"update.check": {updateAvailable()}},
	}
	_, m := testModel(t, f)
	m.Begin("en")
	if m.Phase.Peek() != phaseUnreachable {
		t.Fatalf("phase = %v", m.Phase.Peek())
	}
	m.Retry("en")
	if m.Phase.Peek() != phaseReady || !m.CanUpdate() {
		t.Fatalf("after retry phase=%v", m.Phase.Peek())
	}
}

func TestUpdateRunPollsUntilInstalledThenRestarts(t *testing.T) {
	f := &fake{replies: map[string][]any{
		"update.check": {updateAvailable()},
		"update.run":   {map[string]any{"status": map[string]any{"running": true, "command": "rove update", "code": nil, "output": ""}}},
		"update.status": {
			map[string]any{"status": nil},
			map[string]any{"status": map[string]any{"running": true, "command": "rove update", "code": nil, "output": "Updating x"}},
			map[string]any{"status": map[string]any{"running": false, "command": "rove update", "code": 0, "output": "✓ done"}},
		},
	}}
	_, m := testModel(t, f)
	m.Begin("en")
	if m.Restarting.Peek() || m.Installed() {
		t.Fatal("installed before running")
	}
	m.Update()
	if f.count("update.run") != 1 || m.Run.Peek() == nil || !m.Run.Peek().Running || len(f.ticks) != 1 {
		t.Fatalf("run status = %+v ticks=%d", m.Run.Peek(), len(f.ticks))
	}
	if got := installStep(m.Run.Peek().Output); got != 1 {
		t.Fatalf("step=%d", got)
	}
	if m.CanUpdate() {
		t.Fatal("can update while running")
	}
	m.Update()
	if f.count("update.run") != 1 {
		t.Fatal("second update.run while running")
	}
	f.fireTick(t)
	if !m.Installed() || len(f.ticks) != 0 {
		t.Fatalf("installed=%v ticks=%d", m.Installed(), len(f.ticks))
	}
	if m.CanUpdate() {
		t.Fatal("can update after install")
	}
	m.Restart()
	m.Restart()
	if f.count("update.restart") != 1 || !m.Restarting.Peek() {
		t.Fatalf("restart calls=%d restarting=%v", f.count("update.restart"), m.Restarting.Peek())
	}
}

func TestFailedRunKeepsRestartOff(t *testing.T) {
	f := &fake{replies: map[string][]any{
		"update.check":  {updateAvailable()},
		"update.run":    {map[string]any{"status": map[string]any{"running": false, "command": "rove update", "code": 1, "output": "bad"}}},
		"update.status": {map[string]any{"status": nil}, map[string]any{"status": map[string]any{"running": false, "command": "rove update", "code": 1, "output": "bad"}}},
	}}
	_, m := testModel(t, f)
	m.Begin("en")
	m.Update()
	if m.Installed() || !m.CanUpdate() {
		t.Fatalf("installed=%v canUpdate=%v", m.Installed(), m.CanUpdate())
	}
	m.Restart()
	if f.count("update.restart") != 0 {
		t.Fatal("restart without a successful install")
	}
	if len(f.ticks) != 0 {
		t.Fatal("polling continued after exit")
	}
}

func TestBusyResumesPolling(t *testing.T) {
	f := &fake{
		errs: map[string][]error{"update.run": {&bridge.APIError{Code: "BUSY", Message: "an update is already running"}}},
		replies: map[string][]any{
			"update.check": {updateAvailable()},
			"update.status": {
				map[string]any{"status": nil},
				map[string]any{"status": map[string]any{"running": true, "command": "rove update", "code": nil, "output": ""}},
			},
		},
	}
	_, m := testModel(t, f)
	m.Begin("en")
	m.Update()
	if m.Run.Peek() == nil || !m.Run.Peek().Running || len(f.ticks) != 1 {
		t.Fatalf("run=%+v ticks=%d", m.Run.Peek(), len(f.ticks))
	}
	if m.Notice.Peek() != "" {
		t.Fatalf("notice = %q", m.Notice.Peek())
	}
}

func TestStartFailureShowsNotice(t *testing.T) {
	f := &fake{
		errs:    map[string][]error{"update.run": {errors.New("spawn denied")}},
		replies: map[string][]any{"update.check": {updateAvailable()}},
	}
	_, m := testModel(t, f)
	m.Begin("en")
	m.Update()
	if !strings.Contains(m.Notice.Peek(), "spawn denied") || m.Run.Peek() != nil {
		t.Fatalf("notice=%q run=%+v", m.Notice.Peek(), m.Run.Peek())
	}
	f.errs["update.run"] = nil
	running := map[string]any{"status": map[string]any{"running": true, "command": "c", "code": nil, "output": ""}}
	f.replies["update.run"] = []any{running}
	f.replies["update.status"] = []any{running}
	m.Update()
	if m.Run.Peek() == nil {
		t.Fatal("update not retried after a start failure")
	}
}

func TestRestartRefusedReenables(t *testing.T) {
	f := &fake{
		errs: map[string][]error{"update.restart": {&bridge.APIError{Code: "BUSY"}}},
		replies: map[string][]any{
			"update.check":  {updateAvailable()},
			"update.status": {map[string]any{"status": map[string]any{"running": false, "command": "c", "code": 0, "output": ""}}},
		},
	}
	_, m := testModel(t, f)
	m.Begin("en")
	m.Restart()
	if m.Restarting.Peek() {
		t.Fatal("restarting stuck after an API refusal")
	}
}

func TestStalePollIsDroppedAfterClose(t *testing.T) {
	f := &fake{replies: map[string][]any{
		"update.check":  {updateAvailable()},
		"update.status": {map[string]any{"status": map[string]any{"running": true, "command": "c", "code": nil, "output": ""}}, map[string]any{"status": nil}},
	}}
	app, m := testModel(t, f)
	m.Begin("en")
	if len(f.ticks) != 1 {
		t.Fatalf("ticks = %d", len(f.ticks))
	}
	m.Close()
	if app.Page.Peek() != "" {
		t.Fatalf("page = %q", app.Page.Peek())
	}
	f.fireTick(t)
	if len(f.ticks) != 0 {
		t.Fatal("polling rescheduled after close")
	}
}

func TestReleaseURL(t *testing.T) {
	f := &fake{replies: map[string][]any{"update.check": {updateAvailable()}}}
	_, m := testModel(t, f)
	m.Begin("en")
	m.OpenRelease()
	if len(f.opened) != 1 || f.opened[0] != "https://example.test/r/1.1.0" || m.Notice.Peek() != i18n.Peek("update.releaseOpened") {
		t.Fatalf("opened=%v notice=%q", f.opened, m.Notice.Peek())
	}
	f.openErr = errors.New("no browser")
	m.OpenRelease()
	if m.Notice.Peek() != i18n.Peek("update.releaseError") {
		t.Fatalf("notice = %q", m.Notice.Peek())
	}

	m.Reply.Set(checkReply{Current: "1.0.0", Info: &info{Latest: "1.0.0"}})
	if got := m.ReleaseURL(); got != releaseBase+"1.0.0" {
		t.Fatalf("tag url = %q", got)
	}
	m.Reply.Set(checkReply{})
	if m.ReleaseURL() != "" {
		t.Fatal("url from nothing")
	}
	m.OpenRelease()
	if m.Notice.Peek() != i18n.Peek("update.releaseUrlNone") {
		t.Fatalf("notice = %q", m.Notice.Peek())
	}
}

func TestInstallStep(t *testing.T) {
	if installStep("") != 0 || installStep("Updating @x") != 1 || installStep("Updating @x\n✓ ok") != 2 {
		t.Fatal("install step mapping")
	}
}

func TestPageRegistration(t *testing.T) {
	r := &feature.Registry{}
	Register(r)
	p, ok := r.Page(pageID)
	if !ok || p.Title() == "" || p.Title() == "update.title" {
		t.Fatalf("page = %+v", p)
	}
	zh := state.New(bridge.Config{URL: "ws://127.0.0.1:1"}, "zh")
	defer zh.Close()
	if got := p.Title(); got != "更新" {
		t.Fatalf("zh title = %q", got)
	}
	state.New(bridge.Config{URL: "ws://127.0.0.1:1"}, "en").Close()
	if got := p.Title(); got != "Update" {
		t.Fatalf("en title = %q", got)
	}
}

func TestPageKeys(t *testing.T) {
	f := &fake{replies: map[string][]any{
		"update.check": {updateAvailable()},
		"update.run":   {map[string]any{"status": map[string]any{"running": true, "command": "rove update", "code": nil, "output": ""}}},
		"update.status": {
			map[string]any{"status": nil},
			map[string]any{"status": map[string]any{"running": true, "command": "rove update", "code": nil, "output": ""}},
		},
	}}
	app, m := testModel(t, f)
	models[app] = m
	t.Cleanup(func() { delete(models, app) })
	tt := ui.NewTester(func() { View(app, nil) }, 900, 700)
	tt.Frame()
	for _, want := range []string{"v1.1.0", i18n.T("update.updateNow"), i18n.T("update.openRelease"), "faster"} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q in %q", want, tt.Texts())
		}
	}
	tt.Key(0, ui.KeyR)
	if len(f.opened) != 1 {
		t.Fatalf("r opened %v", f.opened)
	}
	tt.Key(0, ui.KeyU)
	if f.count("update.run") != 1 || !m.Run.Peek().Running {
		t.Fatalf("u did not start the update: %+v", m.Run.Peek())
	}
	tt.Key(0, ui.KeyEscape)
	if app.Page.Peek() != "" {
		t.Fatalf("esc left page %q", app.Page.Peek())
	}
	app.Page.Set(pageID)
	tt.Key(0, ui.KeyQ)
	if app.Page.Peek() != "" {
		t.Fatalf("q left page %q", app.Page.Peek())
	}
	app.Page.Set(pageID)
	tt.Key(ui.Ctrl, ui.KeyC)
	if app.Page.Peek() != "" {
		t.Fatalf("ctrl+c left page %q", app.Page.Peek())
	}
}
