package terminal

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
	"rove-native/internal/state"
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

	sessions map[string]*tabSession

	mu        sync.Mutex
	keys      func(ui.Modifiers, ui.Key) bool
	focusFn   func(taskID, tabID, leafID string)
	quoteFn   func(taskID, tabID, text string) bool
	handoffFn func(taskID, tabID string)
	panes     map[*pane]struct{}
	parked    map[paneKey]*pane
	docks     map[*dock]struct{}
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
	m.app.Post(fn)
}

func (m *manager) detach(stream string) {
	kit.Go[json.RawMessage](m.app, 5*time.Second, "term.detach", map[string]any{"stream": stream}, nil)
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
