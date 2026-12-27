package workspace

import (
	"encoding/json"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/kit"
)

type taskState struct {
	taskID string

	Tabs         *ui.Signal[[]Tab]
	Rev          *ui.Signal[int]
	Err          *ui.Signal[string]
	SelTab       *ui.Signal[string]
	SelLeaf      *ui.Signal[string]
	ChatOn       *ui.Signal[bool]
	ChatSet      *ui.Signal[bool]
	ForcedChat   *ui.Signal[bool]
	ChatEmptyRev *ui.Signal[int]

	chatEmpty map[string]bool

	tabs          []Tab
	lastTab       string
	pendingSelect string
	pendingLeaf   string
	requested     bool
	fetching      bool
	again         bool
	seq           int
}

func (m *Model) taskState(taskID string) *taskState {
	ts := m.tasks[taskID]
	if ts == nil {
		ts = &taskState{
			taskID:       taskID,
			Tabs:         ui.NewSignalFunc([]Tab(nil), tabdata.Equal),
			Rev:          ui.NewSignal(0),
			Err:          ui.NewSignal(""),
			SelTab:       ui.NewSignal(""),
			SelLeaf:      ui.NewSignal(""),
			ChatOn:       ui.NewSignal(false),
			ChatSet:      ui.NewSignal(false),
			ForcedChat:   ui.NewSignal(false),
			ChatEmptyRev: ui.NewSignal(0),
			chatEmpty:    map[string]bool{},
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
		kit.Go(m.app, 10*time.Second, "task.tabs", map[string]any{"taskId": taskID}, func(reply tabdata.Reply, err error) {
			m.finishTabs(ts, seq, reply, err)
		})
	}
}

func (m *Model) finishTabs(ts *taskState, seq int, reply tabdata.Reply, err error) {
	if seq != ts.seq {
		return
	}
	ts.fetching = false
	if err != nil {
		if kit.Offline(err) {
			if ts.again && m.app.IsOpen() {
				ts.again = false
				m.refreshTask(ts, true)
				return
			}
			ts.again = false
			return
		}
		ts.again = false
		ts.Err.Set(kit.ErrorText(err))
		return
	}
	tabs := reply.Indexed()
	ts.tabs = tabs
	ts.Tabs.Set(tabs)
	ts.Err.Set("")
	ts.Rev.Set(ts.Rev.Peek() + 1)
	m.syncTabs(ts, tabs)
	if pending := ts.pendingSelect; pending != "" {
		leaf := ts.pendingLeaf
		ts.pendingSelect, ts.pendingLeaf = "", ""
		if t, ok := m.findTab(ts, pending); ok {
			m.selectTab(ts, pending)
			if leaf != "" && t.HasLeaf(leaf) {
				m.setLeaf(ts, t, leaf)
			}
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
	kit.Go[json.RawMessage](m.app, 5*time.Second, "ui.viewing", args, nil)
}
