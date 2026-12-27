package workspace

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Hooks struct {
	TerminalView      func(app *state.App, taskID, tabID, leafID string, focus ...func() bool)
	TerminalFocus     func(app *state.App, taskID, tabID, leafID string) bool
	TerminalSearch    func(app *state.App, taskID, tabID, leafID string) bool
	TerminalSize      func(app *state.App, taskID, tabID, leafID string) (cols, rows int, ok bool)
	TerminalKeys      func(app *state.App, fn func(mods ui.Modifiers, key ui.Key) bool)
	TerminalFocusHook func(app *state.App, fn func(taskID, tabID, leafID string))
	TerminalQuote     func(app *state.App)
	TerminalReattach  func(app *state.App, taskID, tabID, leafID string)
	PanelButtons      func(app *state.App, r *feature.Registry, bot bool)
	ChatComposer      func(app *state.App, r *feature.Registry, taskID, tabID string, focused func() bool)
	ChatView          func(app *state.App, r *feature.Registry, taskID, tabID string, focused func() bool, onEmpty func())
	WelcomeView       func(app *state.App)
	ChatFocus         func(app *state.App, taskID, tabID string)
	InitialTab        func(app *state.App, taskID string) string
	TabSelected       func(app *state.App, taskID, tabID string)
}

var (
	hooksMu    sync.Mutex
	hooksByReg = map[*feature.Registry]Hooks{}
)

func Register(r *feature.Registry, hooks Hooks) {
	hooksMu.Lock()
	hooksByReg[r] = hooks
	hooksMu.Unlock()
	r.AddPage(feature.Page{
		ID:    "workspace",
		Title: func() string { return i18n.T("workspace.pageTitle") },
		Icon:  "terminal",
		View:  View,
	})
	registerCommands(r)
}

func hooksFor(r *feature.Registry) Hooks {
	hooksMu.Lock()
	defer hooksMu.Unlock()
	return hooksByReg[r]
}

type taskState struct {
	taskID string

	Tabs         *ui.Signal[[]Tab]
	Rev          *ui.Signal[int]
	Err          *ui.Signal[string]
	SelTab       *ui.Signal[string]
	SelLeaf      *ui.Signal[string]
	ChatOn       *ui.Signal[bool]
	ChatSet      *ui.Signal[bool]
	ChatEmptyRev *ui.Signal[int]

	chatEmpty map[string]bool

	tabs          []Tab
	lastTab       string
	pendingSelect string
	requested     bool
	fetching      bool
	again         bool
	seq           int

	splits map[string]string
}

type leafMem struct {
	sig  string
	leaf string
}

type renameTarget struct {
	kind   string
	taskID string
	tabID  string
	leafID string
}

type Model struct {
	app   *state.App
	reg   *feature.Registry
	hooks Hooks

	post    func(func())
	request func(ctx context.Context, op string, args any, out any) error

	tasks map[string]*taskState

	mu              sync.Mutex
	ratios          map[string]*ui.Signal[[]float32]
	SidebarRev      *ui.Signal[int]
	sidebarTabs     map[string][]Tab
	sidebarTried    map[string]bool
	sidebarFetching bool
	ModPanes        *ui.Signal[[]ModPane]
	modsAsked       bool
	leafMem         map[string]leafMem
	keysOnce        bool
	notified        string

	HoverTab *ui.Signal[string]
	Toast    *ui.Signal[string]
	toastSeq int

	RenameOpen  *ui.Signal[bool]
	RenameTitle *ui.Signal[string]
	RenameText  *ui.Signal[string]
	RenameErr   *ui.Signal[string]
	rename      renameTarget

	ConfirmOpen  *ui.Signal[bool]
	ConfirmTitle *ui.Signal[string]
	ConfirmBody  *ui.Signal[string]
	ConfirmLabel *ui.Signal[string]
	confirmFn    func()
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func managerFor(app *state.App, r *feature.Registry) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app, r)
		models[app] = m
	}
	if r != nil {
		m.reg = r
		m.hooks = hooksFor(r)
	}
	return m
}

func managerIf(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	return models[app]
}

func newModel(app *state.App, r *feature.Registry) *Model {
	m := &Model{
		app:          app,
		reg:          r,
		hooks:        hooksFor(r),
		tasks:        map[string]*taskState{},
		ratios:       map[string]*ui.Signal[[]float32]{},
		leafMem:      map[string]leafMem{},
		SidebarRev:   ui.NewSignal(0),
		sidebarTabs:  map[string][]Tab{},
		sidebarTried: map[string]bool{},
		ModPanes:     ui.NewSignalFunc([]ModPane(nil), modPanesEqual),
		HoverTab:     ui.NewSignal(""),
		Toast:        ui.NewSignal(""),
		RenameOpen:   ui.NewSignal(false),
		RenameTitle:  ui.NewSignal(""),
		RenameText:   ui.NewSignal(""),
		RenameErr:    ui.NewSignal(""),
		ConfirmOpen:  ui.NewSignal(false),
		ConfirmTitle: ui.NewSignal(""),
		ConfirmBody:  ui.NewSignal(""),
		ConfirmLabel: ui.NewSignal(""),
	}
	app.Client.On("tabs", func(raw json.RawMessage) {
		var p struct {
			TaskIDs []string `json:"taskIds"`
		}
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		m.dispatch(func() {
			changed := false
			for _, id := range p.TaskIDs {
				delete(m.sidebarTabs, id)
				delete(m.sidebarTried, id)
				changed = true
				ts := m.tasks[id]
				if ts == nil {
					continue
				}
				m.refreshTask(ts, true)
			}
			if changed {
				m.SidebarRev.Set(m.SidebarRev.Peek() + 1)
			}
		})
	})
	app.Client.OnOpen(func() {
		m.dispatch(func() {
			m.sidebarTried = map[string]bool{}
			m.sidebarTabs = map[string][]Tab{}
			m.SidebarRev.Set(m.SidebarRev.Peek() + 1)
			m.modsAsked = false
			for _, ts := range m.tasks {
				m.refreshTask(ts, true)
			}
		})
	})
	return m
}

func (m *Model) dispatch(fn func()) {
	if m.post != nil {
		m.post(fn)
		return
	}
	m.app.Post(fn)
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func errorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	if err == nil {
		return ""
	}
	return err.Error()
}

func apiCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}

func (m *Model) toast(msg string) {
	m.toastSeq++
	seq := m.toastSeq
	m.Toast.Set(msg)
	time.AfterFunc(5*time.Second, func() {
		m.dispatch(func() {
			if m.toastSeq == seq {
				m.Toast.Set("")
			}
		})
	})
}

func (m *Model) fail(err error) {
	if apiCode(err) == "NOT_CONNECTED" {
		return
	}
	m.toast(i18n.Peek("workspace.opFailed") + errorText(err))
}

func (m *Model) taskState(taskID string) *taskState {
	ts := m.tasks[taskID]
	if ts == nil {
		ts = &taskState{
			taskID:       taskID,
			Tabs:         ui.NewSignalFunc([]Tab(nil), tabsEqual),
			Rev:          ui.NewSignal(0),
			Err:          ui.NewSignal(""),
			SelTab:       ui.NewSignal(""),
			SelLeaf:      ui.NewSignal(""),
			ChatOn:       ui.NewSignal(false),
			ChatSet:      ui.NewSignal(false),
			ChatEmptyRev: ui.NewSignal(0),
			chatEmpty:    map[string]bool{},
			splits:       map[string]string{},
		}
		m.tasks[taskID] = ts
	}
	return ts
}

func (m *Model) enterTask(ts *taskState) {
	if !m.keysOnce {
		m.keysOnce = true
		if m.hooks.TerminalKeys != nil {
			m.hooks.TerminalKeys(m.app, m.handleKey)
		}
		if m.hooks.TerminalFocusHook != nil {
			m.hooks.TerminalFocusHook(m.app, m.onTerminalFocus)
		}
		if m.hooks.TerminalQuote != nil {
			m.hooks.TerminalQuote(m.app)
		}
	}
	if len(ts.tabs) > 0 {
		m.syncTabs(ts, ts.tabs)
	}
	m.refreshTask(ts, false)
}

func (m *Model) refreshTask(ts *taskState, force bool) {
	if !force && ts.requested {
		return
	}
	if !m.app.IsOpen() {
		return
	}
	ts.requested = true
	if ts.fetching {
		if force {
			ts.again = true
		}
	} else {
		ts.fetching = true
		ts.seq++
		seq := ts.seq
		taskID := ts.taskID
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			var reply tabsReply
			err := m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &reply)
			m.dispatch(func() { m.finishTabs(ts, seq, reply, err) })
		}()
	}
}

func (m *Model) finishTabs(ts *taskState, seq int, reply tabsReply, err error) {
	if seq != ts.seq {
		return
	}
	ts.fetching = false
	if err != nil {
		if apiCode(err) == "NOT_CONNECTED" {
			if ts.again && m.app.IsOpen() {
				ts.again = false
				m.refreshTask(ts, true)
				return
			}
			ts.again = false
			return
		}
		ts.again = false
		ts.Err.Set(errorText(err))
		return
	}
	tabs := make([]Tab, len(reply.Tabs))
	for i, row := range reply.Tabs {
		row.Index = i
		tabs[i] = row
	}
	ts.tabs = tabs
	ts.Tabs.Set(tabs)
	ts.Err.Set("")
	ts.Rev.Set(ts.Rev.Peek() + 1)
	m.syncTabs(ts, tabs)
	if pending := ts.pendingSelect; pending != "" {
		ts.pendingSelect = ""
		if _, ok := m.findTab(ts, pending); ok {
			m.selectTab(ts, pending)
		}
	}
	if ts.again {
		ts.again = false
		m.refreshTask(ts, true)
	}
}

func preferredTab(tabs []Tab) (Tab, bool) {
	for _, t := range tabs {
		if t.Alive == nil || *t.Alive {
			return t, true
		}
	}
	if len(tabs) > 0 {
		return tabs[0], true
	}
	return Tab{}, false
}

func (m *Model) findTab(ts *taskState, id string) (Tab, bool) {
	for _, t := range ts.tabs {
		if t.ID == id {
			return t, true
		}
	}
	return Tab{}, false
}

func (m *Model) syncTabs(ts *taskState, tabs []Tab) {
	oldByID := make(map[string]Tab, len(ts.tabs))
	for _, t := range ts.tabs {
		oldByID[t.ID] = t
	}
	ts.tabs = tabs
	present := map[string]bool{}
	chatChanged := false
	for _, t := range tabs {
		present[t.ID] = true
		if old, ok := oldByID[t.ID]; ok && tabDead(old) && tabAlive(t) && ts.chatEmpty[t.ID] {
			delete(ts.chatEmpty, t.ID)
			chatChanged = true
		}
		key := ts.taskID + "::" + t.ID
		sig := splitKey(t.Split)
		if old, ok := ts.splits[key]; !ok || old != sig {
			ts.splits[key] = sig
			m.resetRatios(key)
		}
	}
	for key := range ts.splits {
		id := strings.TrimPrefix(key, ts.taskID+"::")
		if !present[id] {
			delete(ts.splits, key)
			m.resetRatios(key)
			delete(m.leafMem, key)
		}
	}
	sel := ts.SelTab.Peek()
	if !present[sel] {
		next := ""
		if ts.pendingSelect != "" && present[ts.pendingSelect] {
			next = ts.pendingSelect
		} else if ts.lastTab != "" && present[ts.lastTab] {
			next = ts.lastTab
		} else if m.hooks.InitialTab != nil {
			if initial := m.hooks.InitialTab(m.app, ts.taskID); initial != "" && present[initial] {
				next = initial
			}
		}
		if next == "" {
			if t, ok := preferredTab(tabs); ok {
				next = t.ID
			}
		}
		if sel != next {
			ts.SelTab.Set(next)
		}
		sel = next
		if sel != "" {
			ts.lastTab = sel
			m.reportViewing(ts.taskID, sel)
			m.notifySelected(ts)
		}
	}
	m.notifySelected(ts)
	if t, ok := m.findTab(ts, sel); ok {
		leaf := m.activeLeaf(ts, t)
		if ts.SelLeaf.Peek() != leaf {
			ts.SelLeaf.Set(leaf)
		}
	}
	if len(ts.chatEmpty) > 0 {
		for id := range ts.chatEmpty {
			if !present[id] {
				delete(ts.chatEmpty, id)
				chatChanged = true
			}
		}
	}
	if chatChanged {
		ts.ChatEmptyRev.Set(ts.ChatEmptyRev.Peek() + 1)
	}
}

func tabAlive(t Tab) bool {
	if t.EngineAlive != nil {
		return *t.EngineAlive
	}
	if t.Alive != nil {
		return *t.Alive
	}
	return true
}

func tabDead(t Tab) bool {
	if t.EngineAlive != nil {
		return !*t.EngineAlive
	}
	return t.Alive != nil && !*t.Alive
}

func (m *Model) reportViewing(taskID, tabID string) {
	if taskID == "" || !m.app.IsOpen() {
		return
	}
	args := map[string]any{"taskId": taskID, "attended": true}
	if tabID != "" {
		args["tabId"] = tabID
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = m.do(ctx, "ui.viewing", args, nil)
	}()
}

func (m *Model) activeLeaf(ts *taskState, tab Tab) string {
	if tab.Split == nil {
		return ""
	}
	sig := leafSignature(tab.Split)
	key := ts.taskID + "::" + tab.ID
	if mem, ok := m.leafMem[key]; ok && mem.sig == sig && tab.HasLeaf(mem.leaf) {
		return mem.leaf
	}
	if tab.Split.ActiveLeafID != "" && tab.HasLeaf(tab.Split.ActiveLeafID) {
		return tab.Split.ActiveLeafID
	}
	if ls := tab.Leaves(); len(ls) > 0 {
		return ls[0].ID
	}
	return "leaf-1"
}

func (m *Model) selectTab(ts *taskState, tabID string) {
	if tabID == "" || ts.SelTab.Peek() == tabID {
		return
	}
	t, ok := m.findTab(ts, tabID)
	if !ok {
		return
	}
	ts.SelTab.Set(tabID)
	ts.lastTab = tabID
	leaf := m.activeLeaf(ts, t)
	if ts.SelLeaf.Peek() != leaf {
		ts.SelLeaf.Set(leaf)
	}
	m.reportViewing(ts.taskID, tabID)
	m.notifySelected(ts)
	m.app.Post(func() { m.focusTerminal(ts, t) })
}

func (m *Model) notifySelected(ts *taskState) {
	if m.hooks.TabSelected == nil || m.app.Selected.Peek() != ts.taskID {
		return
	}
	id := ts.SelTab.Peek()
	if id == "" {
		return
	}
	key := ts.taskID + "::" + id
	if m.notified == key {
		return
	}
	m.notified = key
	m.hooks.TabSelected(m.app, ts.taskID, id)
}

func (m *Model) setLeaf(ts *taskState, tab Tab, leaf string) {
	if tab.Split == nil {
		leaf = ""
	} else if leaf != "" && tab.Split != nil {
		m.leafMem[ts.taskID+"::"+tab.ID] = leafMem{sig: leafSignature(tab.Split), leaf: leaf}
	}
	if ts.SelLeaf.Peek() != leaf {
		ts.SelLeaf.Set(leaf)
	}
	if tab.ID == ts.SelTab.Peek() && m.hooks.TerminalFocus != nil && !m.effectiveChatPeek(ts, tab) {
		m.hooks.TerminalFocus(m.app, ts.taskID, tab.ID, leaf)
	}
}

func (m *Model) onTerminalFocus(taskID, tabID, leafID string) {
	if m.app.Selected.Peek() != taskID {
		return
	}
	ts := m.tasks[taskID]
	if ts == nil {
		return
	}
	tab, ok := m.findTab(ts, tabID)
	if !ok || !tab.IsSplit() {
		return
	}
	leaf := leafID
	if leaf == "" {
		leaf = "leaf-1"
	}
	if !tab.HasLeaf(leaf) || ts.SelLeaf.Peek() == leaf {
		return
	}
	m.leafMem[taskID+"::"+tabID] = leafMem{sig: leafSignature(tab.Split), leaf: leaf}
	ts.SelLeaf.Set(leaf)
}

func (m *Model) selected(ts *taskState) (Tab, bool) {
	return m.findTab(ts, ts.SelTab.Peek())
}

func (m *Model) selectedLeaf(ts *taskState, tab Tab) string {
	if tab.Split == nil {
		return ""
	}
	leaf := ts.SelLeaf.Peek()
	if leaf == "" || (len(tab.Leaves()) > 1 && !tab.HasLeaf(leaf)) {
		return m.activeLeaf(ts, tab)
	}
	return leaf
}

func (m *Model) selectedLeafPeek(ts *taskState, tab Tab) string {
	return m.selectedLeaf(ts, tab)
}

func (m *Model) cycleLeaf(ts *taskState, tab Tab, delta int) {
	if !tab.IsSplit() {
		return
	}
	order := splitLeavesOrdered(tab.Split)
	if len(order) == 0 {
		return
	}
	cur := m.selectedLeaf(ts, tab)
	at := 0
	for i, id := range order {
		if id == cur {
			at = i
			break
		}
	}
	next := order[(at+delta+len(order))%len(order)]
	m.setLeaf(ts, tab, next)
}

func (m *Model) focusTerminal(ts *taskState, tab Tab) {
	if m.app.Selected.Peek() != ts.taskID || ts.SelTab.Peek() != tab.ID {
		return
	}
	if m.effectiveChatPeek(ts, tab) {
		return
	}
	if m.hooks.TerminalFocus == nil {
		return
	}
	leaf := m.selectedLeaf(ts, tab)
	m.hooks.TerminalFocus(m.app, ts.taskID, tab.ID, leaf)
}

func (m *Model) chatKey(ts *taskState, tabID string) string {
	return ts.taskID + "::" + tabID
}

// canChat is whether tab has a conversation view: a bot always does, any other
// tab only on an engine whose screen can be read.
func (m *Model) canChat(taskID string, tab Tab) bool {
	if tab.Kind != "engine" {
		return false
	}
	if !m.isBotTask(taskID) && !readsChat(m.app.Tasks.Peek(), taskID, tab) {
		return false
	}
	alive := tab.EngineAlive
	if alive == nil {
		alive = tab.Alive
	}
	return alive == nil || *alive
}

func readsChat(rows []bridge.TaskRow, taskID string, tab Tab) bool {
	protocol := tab.EngineProtocol
	for _, t := range rows {
		if protocol == "" && t.ID == taskID && t.Engine != nil {
			protocol = cmp.Or(t.Engine.Protocol, t.Engine.ID)
		}
	}
	return protocol == "claude" || protocol == "codex"
}

func isBotRow(tiles []bridge.TaskRow, taskID string) bool {
	for _, t := range tiles {
		if t.ID == taskID {
			return t.Connector == "bot" || t.Connector == "bot-chat"
		}
	}
	return false
}

func (m *Model) isBotTask(taskID string) bool {
	return isBotRow(m.app.Tasks.Peek(), taskID)
}

func (m *Model) isBotTaskR(taskID string) bool {
	return isBotRow(m.app.Tasks.Get(), taskID)
}

func (m *Model) effectiveChat(ts *taskState, tab Tab) bool {
	if !m.canChat(ts.taskID, tab) {
		return false
	}
	if m.isBotTaskR(ts.taskID) {
		if ts.ChatSet.Get() {
			return ts.ChatOn.Get()
		}
		return true
	}
	if !ts.ChatOn.Get() {
		return false
	}
	ts.ChatEmptyRev.Get()
	return !ts.chatEmpty[tab.ID]
}

func (m *Model) effectiveChatPeek(ts *taskState, tab Tab) bool {
	if !m.canChat(ts.taskID, tab) {
		return false
	}
	if m.isBotTask(ts.taskID) {
		if ts.ChatSet.Peek() {
			return ts.ChatOn.Peek()
		}
		return true
	}
	if !ts.ChatOn.Peek() {
		return false
	}
	return !ts.chatEmpty[tab.ID]
}

func (m *Model) toggleChat(ts *taskState, tab Tab) {
	if !m.canChat(ts.taskID, tab) {
		return
	}
	bot := m.isBotTask(ts.taskID)
	if m.effectiveChatPeek(ts, tab) {
		ts.ChatSet.Set(true)
		ts.ChatOn.Set(false)
		m.app.Post(func() {
			if m.hooks.TerminalFocus != nil {
				m.hooks.TerminalFocus(m.app, ts.taskID, tab.ID, m.selectedLeaf(ts, tab))
			}
		})
		return
	}
	if bot {
		ts.ChatSet.Set(true)
		ts.ChatOn.Set(true)
		return
	}
	if ts.chatEmpty[tab.ID] {
		delete(ts.chatEmpty, tab.ID)
		ts.ChatEmptyRev.Set(ts.ChatEmptyRev.Peek() + 1)
	}
	ts.ChatOn.Set(true)
}

func (m *Model) chatEmpty(ts *taskState, tabID string) {
	if m.isBotTask(ts.taskID) {
		return
	}
	if !ts.chatEmpty[tabID] {
		ts.chatEmpty[tabID] = true
		ts.ChatEmptyRev.Set(ts.ChatEmptyRev.Peek() + 1)
	}
}

func (m *Model) ratioKey(taskID, tabID, path string) string {
	return taskID + "::" + tabID + "::" + path
}

func (m *Model) groupWeights(taskID, tabID, path string, n int) *ui.Signal[[]float32] {
	key := m.ratioKey(taskID, tabID, path)
	m.mu.Lock()
	defer m.mu.Unlock()
	sig := m.ratios[key]
	if sig == nil || len(sig.Peek()) != n {
		vals := make([]float32, n)
		for i := range vals {
			vals[i] = 1
		}
		sig = ui.NewSignalFunc(vals, func(a, b []float32) bool {
			if len(a) != len(b) {
				return false
			}
			for i := range a {
				if a[i] != b[i] {
					return false
				}
			}
			return true
		})
		m.ratios[key] = sig
	}
	return sig
}

func (m *Model) resetRatios(tabKey string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	prefix := tabKey + "::"
	for key := range m.ratios {
		if strings.HasPrefix(key, prefix) {
			delete(m.ratios, key)
		}
	}
}
