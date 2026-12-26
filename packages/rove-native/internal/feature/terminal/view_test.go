package terminal

import (
	"context"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
)

func waitTester(t *testing.T, tt *ui.Tester, cond func() bool, what string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		tt.Frame()
		if cond() {
			return
		}
		runtime.Gosched()
	}
	t.Fatalf("timed out waiting for %s; texts=%q", what, tt.Texts())
}

func TestEmbeddedStripShowsEndedTabTailAndSwitchesTabs(t *testing.T) {
	app := testApp(t)
	m := managerFor(app)
	var readTabs []string
	m.request = func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "主标签", Alive: new(false)},
				{ID: "tab-2", Kind: "shell", Title: "Shell", Alive: new(false)},
			}
		case "output.read":
			tab, _ := am["tab"].(string)
			readTabs = append(readTabs, tab)
			tail := []string{"$ echo hi", "hi"}
			if tab == "tab-2" {
				tail = []string{"second tab output"}
			}
			*out.(*tailReply) = tailReply{Terminal: &tailTerminal{
				Tail: tail,
				Exit: &tailExit{Code: new(0)},
			}}
		}
		return nil
	}
	selected := ui.NewSignal("tab-1")
	tt := ui.NewTester(func() {
		ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
			TabStrip(app, "dead", selected.Peek(), func(id string) { selected.Set(id) })
			ui.DynamicOn(selected.Get, func(id string) {
				if id == "" {
					return
				}
				View(app, "dead", id)
			})
		})
	}, 360, 600)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool {
		return tt.HasText("会话已结束（退出码 0）") && tt.HasText("主标签") && tt.HasText("hi")
	}, "ended tab tail")
	if err := tt.Click("Shell"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("second tab output") }, "second tab tail")
	if u := tt.Untracked(); len(u) > 0 {
		t.Fatalf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Fatalf("owned writes: %v", w)
	}
	if s := tt.StaticEffects(); len(s) > 0 {
		t.Fatalf("static effects: %v", s)
	}
	for _, tab := range readTabs {
		if tab != "tab-1" && tab != "tab-2" {
			t.Fatalf("output.read tab = %q", tab)
		}
	}
}

func TestEmbeddedAliveTerminalInputAndIME(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	m := managerFor(app)
	inputCalls := make(chan map[string]any, 16)
	resizeCalls := make(chan map[string]any, 8)
	colorsCalls := make(chan map[string]any, 8)
	var attachCalls int
	m.request = func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "main", EngineName: "codex", Alive: new(true), EngineAlive: new(true)},
			}
		case "term.attach":
			attachCalls++
			*out.(*attachReply) = attachReply{
				Stream: "t1::tab-1",
				Alive:  true,
				Replay: b64("\x1b[32mhello\x1b[0m 世界\r\n$ "),
				Cols:   40,
				Rows:   20,
			}
		case "term.input":
			select {
			case inputCalls <- am:
			default:
			}
		case "term.resize":
			select {
			case resizeCalls <- am:
			default:
			}
		case "term.colors":
			select {
			case colorsCalls <- am:
			default:
			}
		}
		return nil
	}
	tt := ui.NewTester(func() { View(app, "t1", "tab-1") }, 420, 640)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool {
		p := m.pane("t1", "tab-1", "")
		return p != nil && p.Phase.Peek() == PhaseLive
	}, "live terminal")
	waitTester(t, tt, func() bool {
		p := m.pane("t1", "tab-1", "")
		return p != nil && p.termEl.Valid()
	}, "terminal element built")
	if !Focus(app, "t1", "tab-1") {
		t.Fatal("Focus did not find the terminal view")
	}
	waitTester(t, tt, func() bool { return tt.Focused("终端") }, "terminal focus")
	if err := tt.Focus("终端"); err != nil {
		t.Fatal(err)
	}
	tt.Type("世界")
	input := recv(t, inputCalls, "typed text")
	if input["data"] != "世界" {
		t.Fatalf("typed input = %v", input)
	}
	tt.Compose("ni", 2)
	caret, ok := tt.TextCaret()
	box, found := tt.Find("终端")
	if !ok || !found {
		t.Fatalf("ime caret ok=%v box=%v", ok, found)
	}
	center := ui.Point{X: caret.X + caret.W/2, Y: caret.Y + caret.H/2}
	if !box.Contains(center) {
		t.Fatalf("ime caret %+v outside terminal %+v", caret, box)
	}
	tt.Compose("", 0)
	tt.SetClipboard("粘贴内容")
	tt.Key(ui.Cmd, ui.KeyV)
	waitTester(t, tt, func() bool {
		select {
		case in := <-inputCalls:
			data, _ := in["data"].(string)
			return strings.Contains(data, "粘贴内容")
		default:
			return false
		}
	}, "pasted text")
	tt.Key(ui.Cmd, ui.KeyA)
	tt.Key(ui.Cmd, ui.KeyC)
	if got := tt.Clipboard(); !strings.Contains(got, "hello 世界") {
		t.Fatalf("copied clipboard = %q", got)
	}
	tt.Resize(520, 640)
	waitTester(t, tt, func() bool {
		select {
		case r := <-resizeCalls:
			cols, _ := r["cols"].(int)
			return cols != 40
		default:
			return false
		}
	}, "resize request")
	if attachCalls != 1 {
		t.Fatalf("resize reattached: %d attach calls", attachCalls)
	}
	app.Palette.Set(theme.DefaultPalettes().Light)
	waitTester(t, tt, func() bool {
		select {
		case c := <-colorsCalls:
			return c["background"] == "#ffffff"
		default:
			return false
		}
	}, "colors after theme change")
	if p := m.pane("t1", "tab-1", ""); p == nil || p.Term.Peek() == nil {
		t.Fatal("terminal dropped before cleanup")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Fatalf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Fatalf("owned writes: %v", w)
	}
	if e := tt.StaticEffects(); len(e) > 0 {
		t.Fatalf("static effects: %v", e)
	}
}

func TestStripFollowsTabPush(t *testing.T) {
	app := testApp(t)
	m := managerFor(app)
	var mu sync.Mutex
	var rows []TabRow
	m.request = func(_ context.Context, op string, args any, out any) error {
		if op == "task.tabs" {
			mu.Lock()
			reply := append([]TabRow(nil), rows...)
			mu.Unlock()
			out.(*tabsReply).Tabs = reply
		}
		return nil
	}
	calls := make(chan string, 4)
	tt := ui.NewTester(func() {
		TabStrip(app, "t1", "", func(id string) { calls <- id })
	}, 360, 120)
	t.Cleanup(tt.Close)
	sess := m.session("t1")
	waitTester(t, tt, func() bool { return sess.Rev.Peek() == 1 }, "initial empty tab fetch")
	mu.Lock()
	rows = []TabRow{
		{ID: "tab-1", Kind: "engine", Title: "new", Alive: new(true)},
	}
	mu.Unlock()
	m.dispatch(func() { sess.refresh(true) })
	waitTester(t, tt, func() bool { return tt.HasText("new") }, "fetched tab label")
	if err := tt.Click("new"); err != nil {
		t.Fatal(err)
	}
	if id := recv(t, calls, "first tab selected"); id != "tab-1" {
		t.Fatalf("onSelect = %q", id)
	}
}

func TestMouseSelectionCopyAndSearchBar(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	m := managerFor(app)
	m.request = func(_ context.Context, op string, args any, out any) error {
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{{ID: "tab-1", Kind: "shell", Alive: new(true)}}
		case "term.attach":
			*out.(*attachReply) = attachReply{
				Stream: "t1::tab-1", Alive: true,
				Replay: b64("alpha beta gamma\r\nsecond needle line\r\n$ "),
				Cols:   80, Rows: 24,
			}
		}
		return nil
	}
	tt := ui.NewTester(func() { View(app, "t1", "tab-1") }, 420, 240)
	t.Cleanup(tt.Close)
	var p *pane
	waitTester(t, tt, func() bool {
		p = m.pane("t1", "tab-1", "")
		return p != nil && p.Phase.Peek() == PhaseLive && p.termEl.Valid()
	}, "live terminal")
	box, ok := tt.Find("终端")
	if !ok {
		t.Fatal("no terminal box")
	}
	tt.Drag(ui.Point{X: box.X + 4, Y: box.Y + 8}, ui.Point{X: box.X + 150, Y: box.Y + 8})
	tt.Frame()
	if got := tt.Clipboard(); !strings.Contains(strings.ToLower(got), "alpha") {
		t.Fatalf("mouse selection clipboard = %q", got)
	}
	if !OpenSearch(app, "t1", "tab-1", "") {
		t.Fatal("OpenSearch returned false")
	}
	waitTester(t, tt, func() bool { return p.SearchOpen.Peek() && p.searchEl.Valid() }, "search bar")
	tt.Focus("搜索终端")
	tt.Type("needle")
	waitTester(t, tt, func() bool {
		st := p.SearchStatus.Peek()
		return st.Text == "needle" && st.Total >= 1
	}, "search matches")
	if !OpenSearch(app, "t1", "tab-1", "") {
		t.Fatal("OpenSearch close returned false")
	}
	waitTester(t, tt, func() bool { return !p.SearchOpen.Peek() }, "search closed")
}
