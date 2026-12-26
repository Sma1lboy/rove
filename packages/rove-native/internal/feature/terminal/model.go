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
	NoticeTabsFailed
	NoticeNotLive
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

type Tab struct {
	Index int
	bridge.TabRow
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

	mu    sync.Mutex
	panes map[*pane]struct{}
	docks map[*dock]struct{}
}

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
				if s := m.sessions[id]; s != nil && s.refs > 0 {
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

func (m *manager) paneList() []*pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]*pane, 0, len(m.panes))
	for p := range m.panes {
		out = append(out, p)
	}
	return out
}

func (m *manager) pane(taskID, tabID string) *pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	for p := range m.panes {
		if p.taskID == taskID && p.tabID == tabID {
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
		if s.refs > 0 {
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
		var reply bridge.TabsReply
		err := s.m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &reply)
		s.m.dispatch(func() { s.finish(seq, reply, err) })
	}()
}

func (s *tabSession) finish(seq int, reply bridge.TabsReply, err error) {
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
		boolEqual(a.Alive, b.Alive) && boolEqual(a.EngineAlive, b.EngineAlive)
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

func terminalTheme(p theme.Palette) *myterm.Theme {
	return &myterm.Theme{
		Foreground: p.Ink,
		Background: p.Paper,
		Cursor:     p.Accent,
		CursorText: p.Paper,
		Selection:  p.Menu,
		Palette: [16]style.Color{
			p.Paper, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.Accent, p.Muted,
			p.Subtle, p.Error, p.Success, p.Warning,
			p.Info, p.Merged, p.Accent, p.Ink,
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
