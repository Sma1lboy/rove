package terminal

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Phase int

const (
	PhaseIdle Phase = iota
	PhaseLoading
	PhaseEmpty
	PhaseConnecting
	PhaseLive
	PhaseRestored
	PhaseEnded
	PhaseNotLive
	PhaseError
)

type NoticeKind int

const (
	NoticeNone NoticeKind = iota
	NoticeRestored
	NoticeExited
	NoticeExitedNoCode
	NoticeAttachFailed
	NoticeCloseFailed
	NoticeTabsFailed
	NoticeNotLive
	NoticeUploadFailed
	NoticeReopenFailed
	NoticeOpFailed
)

type Notice struct {
	Kind    NoticeKind
	Code    int
	Message string
	Retry   bool
	Error   bool
}

type Held struct {
	Text string
}

type StartFailure struct {
	Cause  string `json:"cause"`
	Engine string `json:"engine"`
	Output string `json:"output"`
	Fix    string `json:"fix"`
}

type TabExit struct {
	Code    *int          `json:"code"`
	Signal  string        `json:"signal"`
	Failure *StartFailure `json:"failure"`
}

type TabStatus struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	State       string  `json:"state"`
	Since       float64 `json:"since"`
	Alive       bool    `json:"alive"`
	Restored    bool    `json:"restored"`
	Tracked     bool    `json:"tracked"`
	Engine      string  `json:"engine"`
	Queue       string  `json:"queue"`
	Pane        string  `json:"pane"`
	AutoResumes bool    `json:"autoResumes"`
}

type SplitNode struct {
	Kind        string      `json:"kind"`
	ID          string      `json:"id"`
	Title       string      `json:"title"`
	Own         bool        `json:"own"`
	EngineName  string      `json:"engineName"`
	Orientation string      `json:"orientation"`
	Children    []SplitNode `json:"children"`
}

type SplitView struct {
	Root         SplitNode `json:"root"`
	ActiveLeafID string    `json:"activeLeafId"`
}

type TabRow struct {
	ID             string     `json:"id"`
	Kind           string     `json:"kind"`
	Title          string     `json:"title"`
	EngineName     string     `json:"engineName"`
	EngineProtocol string     `json:"engineProtocol"`
	Alive          *bool      `json:"alive"`
	EngineAlive    *bool      `json:"engineAlive"`
	Split          *SplitView `json:"split"`
	Exit           *TabExit   `json:"exit"`
	Status         *TabStatus `json:"status"`
	ViewOf         string     `json:"viewOf"`
	Conversation   string     `json:"conversation"`
}

type tabsReply struct {
	Tabs []TabRow `json:"tabs"`
}

type Tab struct {
	Index int
	TabRow
}

func (t Tab) Leaves() []SplitNode {
	if t.Split == nil {
		return nil
	}
	var out []SplitNode
	var walk func(n SplitNode)
	walk = func(n SplitNode) {
		if n.Kind == "leaf" {
			out = append(out, n)
			return
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	walk(t.Split.Root)
	return out
}

func (t Tab) IsSplit() bool {
	return t.Split != nil && len(t.Leaves()) > 1
}

func (t Tab) HasLeaf(id string) bool {
	if id == "" || id == "leaf-1" {
		if t.Split == nil {
			return true
		}
		for _, l := range t.Leaves() {
			if l.ID == "leaf-1" {
				return true
			}
		}
		return false
	}
	for _, l := range t.Leaves() {
		if l.ID == id {
			return true
		}
	}
	return false
}

func (t Tab) HasLivePane() bool {
	if t.Alive == nil || *t.Alive {
		return true
	}
	if t.Split == nil {
		return false
	}
	for _, l := range t.Leaves() {
		if !l.Own {
			return true
		}
	}
	return false
}

type termData struct {
	Stream string `json:"stream"`
	Data   string `json:"data"`
}

type termReset struct {
	Stream string `json:"stream"`
	Replay string `json:"replay"`
}

type termExit struct {
	Stream string `json:"stream"`
	Code   *int   `json:"code"`
}

type termSize struct {
	Stream string `json:"stream"`
	Cols   int    `json:"cols"`
	Rows   int    `json:"rows"`
}

type tailExit struct {
	Code *int `json:"code"`
}

type tailTerminal struct {
	Tail []string  `json:"tail"`
	Exit *tailExit `json:"exit"`
}

type tailReply struct {
	Terminal *tailTerminal `json:"terminal"`
}

type manager struct {
	app       *state.App
	connected bool
	post      func(func())
	request   func(context.Context, string, any, any) error

	sessions map[string]*tabSession

	mu      sync.Mutex
	keys    func(ui.Modifiers, ui.Key) bool
	focusFn func(taskID, tabID, leafID string)
	quoteFn func(taskID, tabID, text string)
	panes   map[*pane]struct{}
	parked  map[paneKey]*pane
	docks   map[*dock]struct{}
}

type paneKey struct {
	task, tab, leaf string
}

func normLeaf(leaf string) string {
	if leaf == "leaf-1" {
		return ""
	}
	return leaf
}

var (
	parkedMax  = 6
	parkedIdle = 10 * time.Minute
)

var (
	managersMu sync.Mutex
	managers   = map[*state.App]*manager{}
)

func managerFor(app *state.App) *manager {
	managersMu.Lock()
	defer managersMu.Unlock()
	m := managers[app]
	if m == nil {
		m = newManager(app)
		managers[app] = m
	}
	return m
}

func managerIf(app *state.App) *manager {
	managersMu.Lock()
	defer managersMu.Unlock()
	return managers[app]
}

func newManager(app *state.App) *manager {
	m := &manager{
		app:       app,
		connected: app.Conn.Peek().Status == state.Open,
		sessions:  map[string]*tabSession{},
		panes:     map[*pane]struct{}{},
		parked:    map[paneKey]*pane{},
		docks:     map[*dock]struct{}{},
	}
	app.Client.On("term.data", func(raw json.RawMessage) {
		var p termData
		if json.Unmarshal(raw, &p) != nil || p.Stream == "" {
			return
		}
		for _, d := range m.eventDocks() {
			d.onData(p.Stream, p.Data)
		}
	})
	app.Client.On("term.reset", func(raw json.RawMessage) {
		var p termReset
		if json.Unmarshal(raw, &p) != nil || p.Stream == "" {
			return
		}
		for _, d := range m.eventDocks() {
			d.onReset(p.Stream, p.Replay)
		}
	})
	app.Client.On("term.exit", func(raw json.RawMessage) {
		var p termExit
		if json.Unmarshal(raw, &p) != nil || p.Stream == "" {
			return
		}
		for _, d := range m.eventDocks() {
			d.onExit(p.Stream, p.Code)
		}
	})
	app.Client.On("term.size", func(raw json.RawMessage) {
		var p termSize
		if json.Unmarshal(raw, &p) != nil || p.Stream == "" {
			return
		}
		for _, d := range m.eventDocks() {
			d.onSize(p.Stream, p.Cols, p.Rows)
		}
	})
	app.Client.On("tabs", func(raw json.RawMessage) {
		var p struct {
			TaskIDs []string `json:"taskIds"`
		}
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		m.dispatch(func() {
			for _, id := range p.TaskIDs {
				if s := m.sessions[id]; s != nil && (s.refs > 0 || s.requested) {
					s.refresh(true)
				}
			}
		})
	})
	app.Client.OnOpen(func() {
		m.dispatch(func() {
			if m.connected {
				return
			}
			m.connected = true
			m.onOpen()
		})
	})
	app.Client.OnStatus(func(st bridge.Status) {
		if st.State == bridge.StateOpen {
			return
		}
		m.dispatch(func() {
			m.connected = false
			m.onDisconnect()
		})
	})
	return m
}

func (m *manager) dispatch(fn func()) {
	if m.post != nil {
		m.post(fn)
		return
	}
	m.app.Post(fn)
}

func (m *manager) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *manager) detach(stream string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = m.do(ctx, "term.detach", map[string]any{"stream": stream}, nil)
	}()
}

func (m *manager) eventDocks() []*dock {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.docks) == 0 {
		return nil
	}
	out := make([]*dock, 0, len(m.docks))
	for d := range m.docks {
		out = append(out, d)
	}
	return out
}

func (m *manager) addDock(d *dock) {
	m.mu.Lock()
	m.docks[d] = struct{}{}
	m.mu.Unlock()
}

func (m *manager) removeDock(d *dock) {
	m.mu.Lock()
	delete(m.docks, d)
	m.mu.Unlock()
}

func (m *manager) addPane(p *pane) {
	m.mu.Lock()
	m.panes[p] = struct{}{}
	m.mu.Unlock()
}

func (m *manager) removePane(p *pane) {
	m.mu.Lock()
	delete(m.panes, p)
	m.mu.Unlock()
}

func (m *manager) keyHandler() func(ui.Modifiers, ui.Key) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.keys
}

func (m *manager) hasActivePane(key paneKey, except *pane) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for p := range m.panes {
		if p != except && p.key == key {
			return true
		}
	}
	return false
}

func (m *manager) activePane(taskID, tabID, leafID string) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	m.mu.Lock()
	defer m.mu.Unlock()
	for p := range m.panes {
		if p.key == key {
			return p
		}
	}
	return nil
}

func (m *manager) takeParked(key paneKey) *pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := m.parked[key]
	if p == nil {
		return nil
	}
	delete(m.parked, key)
	p.parked = false
	p.parkedAt = time.Time{}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
		p.parkTimer = nil
	}
	return p
}

func (m *manager) unpark(p *pane) {
	m.mu.Lock()
	if m.parked[p.key] == p {
		delete(m.parked, p.key)
	}
	m.mu.Unlock()
}

func (m *manager) parkPane(p *pane) {
	m.mu.Lock()
	delete(m.panes, p)
	var evict []*pane
	if old := m.parked[p.key]; old != nil && old != p {
		delete(m.parked, p.key)
		evict = append(evict, old)
	}
	m.parked[p.key] = p
	for len(m.parked) > parkedMax {
		var oldest *pane
		for _, q := range m.parked {
			if q == p {
				continue
			}
			if oldest == nil || q.parkedAt.Before(oldest.parkedAt) {
				oldest = q
			}
		}
		if oldest == nil {
			break
		}
		delete(m.parked, oldest.key)
		evict = append(evict, oldest)
	}
	m.mu.Unlock()
	for _, e := range evict {
		e.discardParked()
	}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
	}
	p.parkTimer = time.AfterFunc(parkedIdle, func() {
		m.dispatch(func() { m.disposeParked(p) })
	})
}

func (m *manager) disposeParked(p *pane) {
	m.mu.Lock()
	if p.closed || m.parked[p.key] != p {
		m.mu.Unlock()
		return
	}
	delete(m.parked, p.key)
	m.mu.Unlock()
	p.discardParked()
}

func (p *pane) discardParked() {
	if p.closed {
		return
	}
	p.parked = false
	p.parkedAt = time.Time{}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
		p.parkTimer = nil
	}
	p.closed = true
	p.teardownTerm()
	if p.s != nil {
		p.s.release()
		p.s = nil
	}
}

func (m *manager) paneList() []*pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]*pane, 0, len(m.panes))
	for p := range m.panes {
		out = append(out, p)
	}
	return out
}

func (m *manager) pane(taskID, tabID, leafID string) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	m.mu.Lock()
	defer m.mu.Unlock()
	if p := m.parked[key]; p != nil && !p.closed {
		return p
	}
	for p := range m.panes {
		if p.key == key {
			return p
		}
	}
	return nil
}

func (m *manager) session(taskID string) *tabSession {
	s := m.sessions[taskID]
	if s == nil {
		s = &tabSession{
			app:    m.app,
			m:      m,
			taskID: taskID,
			Tabs:   ui.NewSignalFunc([]Tab(nil), tabsEqual),
			Gen:    ui.NewSignal(0),
			Rev:    ui.NewSignal(0),
			Err:    ui.NewSignal(""),
		}
		m.sessions[taskID] = s
	}
	return s
}

func (m *manager) onOpen() {
	for _, p := range m.paneList() {
		p.prepareReconnect()
	}
	for _, s := range m.sessions {
		if s.refs > 0 || s.requested {
			s.refresh(true)
		}
	}
}

func (m *manager) onDisconnect() {
	for _, p := range m.paneList() {
		p.disconnected()
	}
}

type tabSession struct {
	app    *state.App
	m      *manager
	taskID string

	Tabs *ui.Signal[[]Tab]
	Gen  *ui.Signal[int]
	Rev  *ui.Signal[int]
	Err  *ui.Signal[string]

	tabs      []Tab
	refs      int
	fetching  bool
	requested bool
	again     bool
	seq       int
}

func (s *tabSession) retain() {
	s.refs++
}

func (s *tabSession) release() {
	if s.refs > 0 {
		s.refs--
	}
}

func (s *tabSession) refresh(force bool) {
	if !force && s.requested {
		return
	}
	if s.taskID == "" || !s.app.IsOpen() {
		return
	}
	s.requested = true
	if s.fetching {
		if force {
			s.again = true
		}
		return
	}
	s.fetching = true
	s.seq++
	seq := s.seq
	taskID := s.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply tabsReply
		err := s.m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &reply)
		s.m.dispatch(func() { s.finish(seq, reply, err) })
	}()
}

func (s *tabSession) finish(seq int, reply tabsReply, err error) {
	if seq != s.seq {
		return
	}
	s.fetching = false
	if err != nil {
		if apiCode(err) == "NOT_CONNECTED" {
			if s.again && s.app.IsOpen() {
				s.again = false
				s.refresh(true)
				return
			}
			s.again = false
			return
		}
		s.again = false
		s.Err.Set(errorText(err))
		s.Gen.Set(s.Gen.Peek() + 1)
		return
	}
	tabs := make([]Tab, len(reply.Tabs))
	for i, row := range reply.Tabs {
		tabs[i] = Tab{Index: i, TabRow: row}
	}
	s.tabs = tabs
	s.Tabs.Set(tabs)
	s.Err.Set("")
	s.Rev.Set(s.Rev.Peek() + 1)
	s.Gen.Set(s.Gen.Peek() + 1)
	if s.again {
		s.again = false
		s.refresh(true)
	}
}

func (s *tabSession) setAlive(id string, alive bool) {
	if len(s.tabs) == 0 {
		return
	}
	next := make([]Tab, len(s.tabs))
	copy(next, s.tabs)
	changed := false
	for i := range next {
		if next[i].ID != id {
			continue
		}
		if next[i].Alive != nil && *next[i].Alive == alive {
			return
		}
		next[i].Alive = new(alive)
		changed = true
	}
	if !changed {
		return
	}
	s.tabs = next
	s.Tabs.Set(next)
}

func (s *tabSession) find(id string) (Tab, bool) {
	for _, t := range s.tabs {
		if t.ID == id {
			return t, true
		}
	}
	return Tab{}, false
}

func sameTab(a, b Tab) bool {
	return a.Index == b.Index && a.ID == b.ID && a.Kind == b.Kind && a.Title == b.Title &&
		a.EngineName == b.EngineName && a.EngineProtocol == b.EngineProtocol &&
		boolEqual(a.Alive, b.Alive) && boolEqual(a.EngineAlive, b.EngineAlive) &&
		a.ViewOf == b.ViewOf && a.Conversation == b.Conversation &&
		sameSplit(a.Split, b.Split) && sameExit(a.Exit, b.Exit) && sameStatus(a.Status, b.Status)
}

func sameSplit(a, b *SplitView) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.ActiveLeafID == b.ActiveLeafID && sameSplitNode(a.Root, b.Root)
}

func sameSplitNode(a, b SplitNode) bool {
	if a.Kind != b.Kind || a.ID != b.ID || a.Title != b.Title || a.Own != b.Own ||
		a.EngineName != b.EngineName || a.Orientation != b.Orientation || len(a.Children) != len(b.Children) {
		return false
	}
	for i := range a.Children {
		if !sameSplitNode(a.Children[i], b.Children[i]) {
			return false
		}
	}
	return true
}

func sameExit(a, b *TabExit) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Signal == b.Signal && intEqual(a.Code, b.Code)
}

func sameStatus(a, b *TabStatus) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func intEqual(a, b *int) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func tabsEqual(a, b []Tab) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if !sameTab(a[i], b[i]) {
			return false
		}
	}
	return true
}

func boolEqual(a, b *bool) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func TabCache(app *state.App, taskID string) (tabs []Tab, loaded bool, errMsg string) {
	if taskID == "" {
		return nil, true, ""
	}
	s := managerFor(app).session(taskID)
	s.refresh(false)
	tabs = s.Tabs.Get()
	rev := s.Rev.Get()
	errMsg = s.Err.Get()
	return tabs, rev > 0 || errMsg != "", errMsg
}

func HoldTabs(app *state.App, taskID string) func() {
	if taskID == "" {
		return func() {}
	}
	s := managerFor(app).session(taskID)
	s.retain()
	s.refresh(false)
	return s.release
}

func SetFocusHandler(app *state.App, fn func(taskID, tabID, leafID string)) {
	m := managerFor(app)
	m.mu.Lock()
	m.focusFn = fn
	m.mu.Unlock()
}

func (m *manager) focusEvent(p *pane) {
	m.mu.Lock()
	fn := m.focusFn
	m.mu.Unlock()
	if fn == nil {
		return
	}
	leaf := p.leaf
	if leaf == "" {
		leaf = "leaf-1"
	}
	fn(p.taskID, p.tabID, leaf)
}

func SetQuoteHandler(app *state.App, fn func(taskID, tabID, text string)) {
	m := managerFor(app)
	m.mu.Lock()
	m.quoteFn = fn
	m.mu.Unlock()
}

func (m *manager) quoteEvent(p *pane, text string) {
	m.mu.Lock()
	fn := m.quoteFn
	m.mu.Unlock()
	if fn == nil {
		return
	}
	fn(p.taskID, p.tabID, text)
}

func SetKeyHandler(app *state.App, fn func(mods ui.Modifiers, key ui.Key) bool) {
	m := managerFor(app)
	m.mu.Lock()
	m.keys = fn
	m.mu.Unlock()
}

func PaneSize(app *state.App, taskID, tabID, leafID string) (cols, rows int, ok bool) {
	m := managerIf(app)
	if m == nil {
		return 0, 0, false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil {
		p = m.pane(taskID, tabID, leafID)
	}
	if p == nil {
		return 0, 0, false
	}
	a := p.currentActive()
	if a != nil && a.term != nil {
		cols, rows = a.term.Size()
		return cols, rows, cols > 0 && rows > 0
	}
	if t := p.Term.Peek(); t != nil {
		cols, rows = t.Size()
		return cols, rows, cols > 0 && rows > 0
	}
	return 0, 0, false
}

func terminalTheme(p theme.Palette) *myterm.Theme {
	return &myterm.Theme{
		Foreground: p.Ink,
		Background: p.Paper,
		Cursor:     p.Accent,
		CursorText: p.Paper,
		Selection:  p.Menu,
		Palette: [16]style.Color{
			p.Paper, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.AccentHover, p.Muted,
			p.Subtle, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.AccentHover, p.Ink,
		},
	}
}

func colorHex(c style.Color) string {
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}

func apiCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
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
