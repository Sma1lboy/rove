package workspace

import (
	"context"
	"runtime"
	"sync"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func testApp(t *testing.T) *state.App {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	p := app.Prefs.Peek()
	p.TabStrip = "always"
	app.Prefs.Set(p)
	app.Conn.Set(state.Conn{Status: state.Open})
	t.Cleanup(app.Close)
	return app
}

func waitTester(t *testing.T, tt *ui.Tester, cond func() bool, what string) {
	t.Helper()
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		tt.Frame()
		if cond() {
			return
		}
		runtime.Gosched()
	}
	t.Fatalf("timed out waiting for %s; texts=%q", what, tt.Texts())
}

type testHooks struct {
	mu          sync.Mutex
	leaves      []string
	focused     []string
	refreshed   []string
	chatMode    int
	chatOnEmpty func()
}

func (h *testHooks) hooks() Hooks {
	var self = h
	return Hooks{
		TerminalView: func(app *state.App, taskID, tabID, leafID string, focus ...func() bool) {
			self.mu.Lock()
			self.leaves = append(self.leaves, taskID+":"+tabID+":"+leafID)
			self.mu.Unlock()
			ui.Column().Key("fake-term:"+tabID+":"+leafID).Label("term:"+leafID).
				Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0)).
				Children(func() {
					ui.Text(func() string { return "term:" + leafID }).Style(s.FontSize(12))
				})
		},
		TerminalFocus: func(app *state.App, taskID, tabID, leafID string) bool {
			self.mu.Lock()
			self.focused = append(self.focused, taskID+":"+tabID+":"+leafID)
			self.mu.Unlock()
			return true
		},
		TerminalSearch: func(app *state.App, taskID, tabID, leafID string) bool {
			return true
		},
		TerminalSize: func(app *state.App, taskID, tabID, leafID string) (int, int, bool) {
			return 80, 24, true
		},
		TerminalKeys:      func(app *state.App, fn func(ui.Modifiers, ui.Key) bool) {},
		TerminalFocusHook: func(app *state.App, fn func(taskID, tabID, leafID string)) {},
		ChatView: func(app *state.App, r *feature.Registry, taskID, tabID string, focused func() bool, onEmpty func()) {
			self.mu.Lock()
			self.chatMode++
			self.chatOnEmpty = onEmpty
			self.mu.Unlock()
			ui.Column().Key("fake-chat").Label("chat:"+taskID+"::"+tabID).
				Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0)).
				Children(func() { ui.Text(func() string { return "chat:" + taskID + "::" + tabID }).Style(s.FontSize(12)) })
		},
	}
}

func cloneNode(n SplitNode) SplitNode {
	if len(n.Children) > 0 {
		cs := make([]SplitNode, len(n.Children))
		for i := range n.Children {
			cs[i] = cloneNode(n.Children[i])
		}
		n.Children = cs
	}
	return n
}

func cloneTabs(in []Tab) []Tab {
	out := make([]Tab, len(in))
	for i, t := range in {
		out[i] = t
		if t.Split != nil {
			sp := *t.Split
			sp.Root = cloneNode(t.Split.Root)
			out[i].Split = &sp
		}
	}
	return out
}

func aliveTab(id, kind, title string, alive bool) Tab {
	return Tab{ID: id, Kind: kind, Title: title, EngineProtocol: "claude", Alive: new(alive), EngineAlive: new(alive)}
}

func TestEmptyWorkspaceWaitsForFirstPayload(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	Register(r, Hooks{WelcomeView: func(app *state.App) {
		ui.Text("welcome-sentinel")
	}})
	tt := ui.NewTester(func() { View(app, r) }, 640, 420)
	t.Cleanup(tt.Close)
	tt.Frame()
	if tt.HasText("welcome-sentinel") || tt.HasText(i18n.T("workspace.selectOne")) {
		t.Fatalf("empty state shown before payload: %v", tt.Texts())
	}
	app.Selected.Set("stale")
	app.Loaded.Set(true)
	tt.Frame()
	if !tt.HasText("welcome-sentinel") {
		t.Fatalf("welcome missing for stale selection: %v", tt.Texts())
	}
}

func TestInitialTabRestoresSavedTabAndFallsBack(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	saved := "tab-2"
	var reported []string
	Register(r, Hooks{
		InitialTab: func(app *state.App, taskID string) string {
			if taskID == "t1" || taskID == "t2" {
				return saved
			}
			return ""
		},
		TabSelected: func(app *state.App, taskID, tabID string) {
			reported = append(reported, taskID+":"+tabID)
		},
	})
	m := managerFor(app, r)
	m.request = func(context.Context, string, any, any) error { return nil }
	tabs := []Tab{
		aliveTab("tab-1", "engine", "One", true),
		aliveTab("tab-2", "shell", "Two", true),
	}
	app.Selected.Set("t1")
	ts := m.taskState("t1")
	m.syncTabs(ts, tabs)
	if ts.SelTab.Peek() != "tab-2" {
		t.Fatalf("initial tab = %q, want tab-2", ts.SelTab.Peek())
	}
	if len(reported) != 1 || reported[0] != "t1:tab-2" {
		t.Fatalf("reported = %v", reported)
	}
	saved = "tab-9"
	app.Selected.Set("t2")
	ts2 := m.taskState("t2")
	m.syncTabs(ts2, tabs)
	if ts2.SelTab.Peek() != "tab-1" {
		t.Fatalf("fallback tab = %q, want tab-1", ts2.SelTab.Peek())
	}
	if len(reported) != 2 || reported[1] != "t2:tab-1" {
		t.Fatalf("reported after fallback = %v", reported)
	}
	app.Selected.Set("t1")
	m.selectTab(ts, "tab-1")
	if ts.SelTab.Peek() != "tab-1" || len(reported) != 3 || reported[2] != "t1:tab-1" {
		t.Fatalf("selected/reported = %q %v", ts.SelTab.Peek(), reported)
	}
}

func TestWorkspaceTabsSplitChatAndDialogs(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	var mu sync.Mutex
	tabs := []Tab{
		aliveTab("tab-1", "engine", "引擎·中文", true),
		aliveTab("tab-2", "shell", "Shell", true),
	}
	var ops []string
	m.request = func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		mu.Lock()
		ops = append(ops, op)
		mu.Unlock()
		switch op {
		case "task.tabs":
			mu.Lock()
			cp := append([]Tab(nil), tabs...)
			mu.Unlock()
			out.(*tabsReply).Tabs = cloneTabs(cp)
		case "tab.new":
			kind, _ := am["kind"].(string)
			id := "tab-3"
			if kind == "engine" {
				id = "tab-4"
			}
			mu.Lock()
			tabs = append(tabs, aliveTab(id, kind, "", true))
			mu.Unlock()
			out.(*newTabReply).TabID = id
			out.(*newTabReply).TaskID = "t1"
		case "tab.rename":
			title, _ := am["title"].(string)
			id, _ := am["tabId"].(string)
			mu.Lock()
			for i := range tabs {
				if tabs[i].ID == id {
					tabs[i].Title = title
				}
			}
			mu.Unlock()
		case "tab.close":
			id, _ := am["tabId"].(string)
			mu.Lock()
			next := tabs[:0]
			for _, row := range tabs {
				if row.ID != id {
					next = append(next, row)
				}
			}
			tabs = append([]Tab(nil), next...)
			mu.Unlock()
		case "tab.move":
			id, _ := am["tabId"].(string)
			dir, _ := am["direction"].(string)
			mu.Lock()
			for i := range tabs {
				if tabs[i].ID != id {
					continue
				}
				j := i + 1
				if dir == "up" {
					j = i - 1
				}
				if j >= 0 && j < len(tabs) {
					tabs[i], tabs[j] = tabs[j], tabs[i]
				}
				break
			}
			mu.Unlock()
		case "tab.split":
			id, _ := am["tabId"].(string)
			action, _ := am["action"].(string)
			mu.Lock()
			for i := range tabs {
				if tabs[i].ID != id {
					continue
				}
				if action == "open" {
					tabs[i].Split = &SplitView{
						ActiveLeafID: "leaf-2",
						Root: SplitNode{Kind: "group", Orientation: "row", Children: []SplitNode{
							{Kind: "leaf", ID: "leaf-1", Own: true},
							{Kind: "leaf", ID: "leaf-2"},
						}},
					}
					out.(*splitReply).Leaf = "leaf-2"
					out.(*splitReply).Changed = true
					out.(*splitReply).Split = tabs[i].Split
				} else if action == "close" {
					tabs[i].Split = nil
					out.(*splitReply).Split = nil
				} else if action == "rename" {
					title, _ := am["title"].(string)
					_ = title
					out.(*splitReply).Split = tabs[i].Split
				}
				break
			}
			mu.Unlock()
		case "ui.viewing":
		}
		return nil
	}
	_ = ops
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, r) }, 760, 520)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool {
		return tt.HasText("引擎·中文") && tt.HasText("Shell") && tt.HasText("term:")
	}, "tabs and terminal")
	if err := tt.Click("Shell"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool {
		ts := m.taskState("t1")
		return ts.SelTab.Peek() == "tab-2"
	}, "select tab-2")
	if err := tt.Click("引擎·中文"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return m.taskState("t1").SelTab.Peek() == "tab-1" }, "select tab-1")
	waitTester(t, tt, func() bool { return tt.HasText("切换到对话视图") || tt.HasText("切换到终端视图") }, "chat toggle")
	if err := tt.Click("切换到对话视图"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("chat:t1::tab-1") }, "chat view")
	h.mu.Lock()
	empty := h.chatOnEmpty
	h.mu.Unlock()
	if empty == nil {
		t.Fatal("chat onEmpty hook not captured")
	}
	app.Post(empty)
	waitTester(t, tt, func() bool { return tt.HasText("term:") }, "terminal fallback for empty chat")
	if err := tt.Click("Shell"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return m.taskState("t1").SelTab.Peek() == "tab-2" && tt.HasText("term:") }, "shell terminal under chat mode")
	if err := tt.Click("引擎·中文"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return m.taskState("t1").SelTab.Peek() == "tab-1" }, "back to engine")
	waitTester(t, tt, func() bool { return tt.HasText("term:") && tt.HasText("切换到对话视图") }, "empty chat tab stays on terminal")
	if err := tt.Click("切换到对话视图"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("chat:t1::tab-1") }, "retry chat on empty tab")
	if err := tt.Click("切换到终端视图"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("term:") }, "back to terminal before split")
	if !m.handleKey(ui.Super, ui.KeyBackslash) {
		t.Fatal("split shortcut not handled")
	}
	waitTester(t, tt, func() bool {
		ts := m.taskState("t1")
		t, ok := m.findTab(ts, "tab-1")
		return ok && t.IsSplit() && tt.HasText("term:leaf-1") && tt.HasText("term:leaf-2")
	}, "split panes")
	before := append([]float32(nil), m.groupWeights("t1", "tab-1", "r", 2).Peek()...)
	handle, ok := tt.Find("调整分屏比例")
	if !ok {
		t.Fatal("no split handle")
	}
	tt.Drag(ui.Point{X: handle.X + handle.W/2, Y: handle.Y + handle.H/2}, ui.Point{X: handle.X + handle.W/2 - 160, Y: handle.Y + handle.H/2})
	tt.Frame()
	after := m.groupWeights("t1", "tab-1", "r", 2).Peek()
	if after[0] >= before[0] || after[1] <= before[1] {
		t.Fatalf("weights after drag = %v, before %v", after, before)
	}
	if err := tt.Click("关闭「引擎·中文」"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool {
		return tt.HasText("会停止这个标签里的 agent。会话和它的 worktree 会保留。")
	}, "close confirm")
	if err := tt.Click("关闭标签页"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return !tt.HasText("引擎·中文") && tt.HasText("Shell") }, "tab closed")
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

func TestWorkspaceRenameDialogKeepsTextOnError(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	tabs := []Tab{aliveTab("tab-1", "shell", "old", true)}
	fail := true
	m.request = func(_ context.Context, op string, args any, out any) error {
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = cloneTabs(tabs)
		case "tab.rename":
			if fail {
				return &bridge.APIError{Code: "BAD_ARGS", Message: "nope"}
			}
			am, _ := args.(map[string]any)
			tabs[0].Title, _ = am["title"].(string)
		case "ui.viewing":
		}
		return nil
	}
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, r) }, 640, 420)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool { return tt.HasText("old") }, "tab strip")
	if !m.handleKey(0, ui.KeyF2) {
		t.Fatal("F2 not handled")
	}
	waitTester(t, tt, func() bool { return tt.HasText("重命名标签页") }, "rename dialog")
	tt.SetClipboard("new name")
	tt.Key(ui.Cmd, ui.KeyA)
	tt.Key(ui.Cmd, ui.KeyV)
	tt.Frame()
	if err := tt.Click("保存"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("重命名失败：nope") }, "rename error")
	if m.RenameText.Peek() != "new name" || !m.RenameOpen.Peek() {
		t.Fatalf("rename state lost: text=%q open=%v", m.RenameText.Peek(), m.RenameOpen.Peek())
	}
	fail = false
	if err := tt.Click("保存"); err != nil {
		t.Fatal(err)
	}
	waitTester(t, tt, func() bool { return tt.HasText("new name") && !m.RenameOpen.Peek() }, "rename applied")
}

func TestWorkspaceDragReorderAndLeafRename(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	var mu sync.Mutex
	tabs := []Tab{
		aliveTab("tab-1", "engine", "Alpha", true),
		aliveTab("tab-2", "shell", "Beta", true),
	}
	moves := 0
	m.request = func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		mu.Lock()
		defer mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = cloneTabs(tabs)
		case "tab.move":
			moves++
			at := -1
			for i := range tabs {
				if tabs[i].ID == am["tabId"] {
					at = i
				}
			}
			j := at + 1
			if am["direction"] == "up" {
				j = at - 1
			}
			if at >= 0 && j >= 0 && j < len(tabs) {
				tabs[at], tabs[j] = tabs[j], tabs[at]
			}
		case "tab.split":
			for i := range tabs {
				if tabs[i].ID != am["tabId"] {
					continue
				}
				switch am["action"] {
				case "open":
					tabs[i].Split = &SplitView{
						ActiveLeafID: "leaf-2",
						Root: SplitNode{Kind: "group", Orientation: "row", Children: []SplitNode{
							{Kind: "leaf", ID: "leaf-1", Own: true, Title: "Alpha"},
							{Kind: "leaf", ID: "leaf-2"},
						}},
					}
					out.(*splitReply).Leaf = "leaf-2"
					out.(*splitReply).Changed = true
					out.(*splitReply).Split = tabs[i].Split
				case "rename":
					title, _ := am["title"].(string)
					leaf, _ := am["leafId"].(string)
					root := tabs[i].Split.Root
					for k := range root.Children {
						if root.Children[k].ID == leaf {
							root.Children[k].Title = title
						}
					}
					tabs[i].Split.Root = root
					out.(*splitReply).Split = tabs[i].Split
				}
			}
		case "ui.viewing":
		}
		return nil
	}
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, r) }, 720, 420)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool { return tt.HasText("Alpha") && tt.HasText("Beta") }, "tabs")
	from, ok := tt.Find("Beta")
	if !ok {
		t.Fatal("no Beta tab")
	}
	to, ok := tt.Find("Alpha")
	if !ok {
		t.Fatal("no Alpha tab")
	}
	tt.Drag(ui.Point{X: from.X + from.W/2, Y: from.Y + from.H/2}, ui.Point{X: to.X + to.W/2, Y: to.Y + to.H/2})
	waitTester(t, tt, func() bool {
		ts := m.taskState("t1")
		mu.Lock()
		moved := moves > 0
		mu.Unlock()
		return len(ts.tabs) == 2 && ts.tabs[0].ID == "tab-2" && moved
	}, "tab reordered")
	ts := m.taskState("t1")
	m.selectTab(ts, "tab-1")
	waitTester(t, tt, func() bool { return ts.SelTab.Peek() == "tab-1" }, "select Alpha")
	if !m.handleKey(ui.Super, ui.KeyBackslash) {
		t.Fatal("split not handled")
	}
	waitTester(t, tt, func() bool { return tt.HasText("term:leaf-1") && tt.HasText("term:leaf-2") }, "split panes")
	if !m.handleKey(0, ui.KeyF2) {
		t.Fatal("F2 not handled")
	}
	waitTester(t, tt, func() bool { return m.RenameOpen.Peek() }, "pane rename dialog")
	m.RenameText.Set("日志")
	tt.Frame()
	m.submitRename()
	waitTester(t, tt, func() bool {
		tb, ok := m.findTab(ts, "tab-1")
		return ok && !m.RenameOpen.Peek() && tb.IsSplit() && tt.HasText("日志")
	}, "pane renamed")
	m.selectTab(ts, "tab-2")
	waitTester(t, tt, func() bool { return ts.SelTab.Peek() == "tab-2" }, "tab-2 selected")
	app.Selected.Set("t2")
	waitTester(t, tt, func() bool { return m.currentTask() != nil && m.currentTask().taskID == "t2" }, "task t2")
	app.Selected.Set("t1")
	waitTester(t, tt, func() bool {
		ts := m.taskState("t1")
		return app.Selected.Peek() == "t1" && ts.SelTab.Peek() == "tab-2"
	}, "selection remembered")
}

func TestNewTabSelectsAfterRefresh(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	var mu sync.Mutex
	tabs := []Tab{aliveTab("tab-1", "shell", "One", true)}
	m.request = func(_ context.Context, op string, args any, out any) error {
		mu.Lock()
		defer mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = cloneTabs(tabs)
		case "tab.new":
			tabs = append(tabs, aliveTab("tab-2", "shell", "Two", true))
			out.(*newTabReply).TabID = "tab-2"
		case "ui.viewing":
		}
		return nil
	}
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, r) }, 600, 320)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool { return tt.HasText("One") }, "initial tab")
	m.newTab(m.taskState("t1"), "shell")
	waitTester(t, tt, func() bool {
		ts := m.taskState("t1")
		if ts.SelTab.Peek() != "tab-2" || ts.pendingSelect != "" {
			return false
		}
		h.mu.Lock()
		defer h.mu.Unlock()
		for _, leaf := range h.leaves {
			if leaf == "t1:tab-2:" {
				return true
			}
		}
		return false
	}, "new tab selected and mounted")
}

func TestChatFollowsSelectedEngineTab(t *testing.T) {
	app := testApp(t)
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	tabs := []Tab{
		aliveTab("tab-1", "engine", "Alpha", true),
		aliveTab("tab-2", "engine", "Beta", true),
	}
	m.request = func(_ context.Context, op string, args any, out any) error {
		if op == "task.tabs" {
			out.(*tabsReply).Tabs = cloneTabs(tabs)
		}
		return nil
	}
	app.Selected.Set("t1")
	tt := ui.NewTester(func() { View(app, r) }, 700, 320)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool { return tt.HasText("Alpha") && tt.HasText("Beta") }, "two engine tabs")
	ts := m.taskState("t1")
	m.toggleChat(ts, tabs[0])
	waitTester(t, tt, func() bool { return tt.HasText("chat:t1::tab-1") }, "chat bound to tab-1")
	m.selectTab(ts, "tab-2")
	waitTester(t, tt, func() bool { return tt.HasText("chat:t1::tab-2") && !tt.HasText("chat:t1::tab-1") }, "chat rebound to tab-2")
	h.mu.Lock()
	empty := h.chatOnEmpty
	h.mu.Unlock()
	if empty == nil {
		t.Fatal("no onEmpty callback")
	}
	empty()
	waitTester(t, tt, func() bool { return tt.HasText("term:") && !tt.HasText("chat:t1::tab-2") }, "empty tab-2 falls back")
	m.selectTab(ts, "tab-1")
	waitTester(t, tt, func() bool { return tt.HasText("chat:t1::tab-1") }, "tab-1 chat unaffected by empty tab-2")
}

func TestBotTaskDefaultsToChat(t *testing.T) {
	app := testApp(t)
	app.Tasks.Set([]bridge.TaskRow{{ID: "bot", Title: "Bot", Label: "Bot", Connector: "bot"}})
	app.Selected.Set("bot")
	r := &feature.Registry{}
	h := &testHooks{}
	Register(r, h.hooks())
	m := managerFor(app, r)
	m.request = func(_ context.Context, op string, args any, out any) error {
		if op == "task.tabs" {
			out.(*tabsReply).Tabs = []Tab{aliveTab("tab-1", "engine", "Engine", true)}
		}
		return nil
	}
	tt := ui.NewTester(func() { View(app, r) }, 760, 360)
	t.Cleanup(tt.Close)
	waitTester(t, tt, func() bool { return tt.HasText("chat:bot::tab-1") }, "bot chat default")
	h.mu.Lock()
	empty := h.chatOnEmpty
	h.mu.Unlock()
	if empty == nil {
		t.Fatal("bot chat did not pass onEmpty")
	}
	empty()
	waitTester(t, tt, func() bool { return tt.HasText("chat:bot::tab-1") }, "bot chat stays after empty history")
	tsBot := m.taskState("bot")
	m.toggleChat(tsBot, aliveTab("tab-1", "engine", "Engine", true))
	waitTester(t, tt, func() bool { return tt.HasText("term:") && !tt.HasText("chat:bot::tab-1") }, "bot chat toggle off")
	m.toggleChat(m.taskState("bot"), aliveTab("tab-1", "engine", "Engine", true))
	waitTester(t, tt, func() bool { return tt.HasText("chat:bot::tab-1") }, "bot chat toggle on")
}

func TestBootTabHookRestoresAndReportsEffectiveTab(t *testing.T) {
	app := testApp(t)
	app.Selected.Set("t1")
	r := &feature.Registry{}
	h := &testHooks{}
	hooks := h.hooks()
	var mu sync.Mutex
	var reported []string
	hooks.InitialTab = func(_ *state.App, taskID string) string {
		if taskID == "t1" {
			return "tab-2"
		}
		return ""
	}
	hooks.TabSelected = func(_ *state.App, taskID, tabID string) {
		mu.Lock()
		reported = append(reported, taskID+":"+tabID)
		mu.Unlock()
	}
	Register(r, hooks)
	m := managerFor(app, r)
	tabs := []Tab{
		aliveTab("tab-1", "engine", "One", true),
		aliveTab("tab-2", "shell", "Two", true),
	}
	m.request = func(_ context.Context, op string, _ any, out any) error {
		if op == "task.tabs" {
			out.(*tabsReply).Tabs = cloneTabs(tabs)
		}
		return nil
	}
	tt := ui.NewTester(func() { View(app, r) }, 800, 500)
	waitTester(t, tt, func() bool {
		return CurrentTab(app, "t1") == "tab-2"
	}, "boot tab selected")
	waitTester(t, tt, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(reported) > 0 && reported[len(reported)-1] == "t1:tab-2"
	}, "boot tab reported")
	ts := m.taskState("t1")
	m.selectTab(ts, "tab-1")
	waitTester(t, tt, func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(reported) > 1 && reported[len(reported)-1] == "t1:tab-1"
	}, "manual tab reported")
}
