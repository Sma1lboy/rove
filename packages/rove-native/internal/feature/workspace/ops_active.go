package workspace

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/keys"
)

func (m *Model) currentTask() *taskState {
	id := m.app.Selected.Peek()
	if id == "" {
		return nil
	}
	return m.tasks[id]
}

func (m *Model) stepTab(ts *taskState, delta int) {
	tabs := ts.tabs
	if len(tabs) == 0 {
		return
	}
	at := -1
	sel := ts.SelTab.Peek()
	for i, t := range tabs {
		if t.ID == sel {
			at = i
			break
		}
	}
	if at < 0 {
		at = 0
	}
	m.selectTab(ts, tabs[(at+delta+len(tabs))%len(tabs)].ID)
}

func (m *Model) renameActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	tab, ok := m.selected(ts)
	if !ok {
		return
	}
	if tab.IsSplit() {
		m.openRenameLeaf(ts, tab, m.selectedLeaf(ts, tab))
		return
	}
	m.openRenameTab(ts, tab)
}

func (m *Model) closeActiveTab() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.closeTabRequest(ts, tab)
	}
}

func (m *Model) closeActiveLeaf() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok && tab.IsSplit() {
		m.closeLeafRequest(ts, tab, m.selectedLeaf(ts, tab))
	}
}

func (m *Model) splitActive(direction string) {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.splitOpen(ts, tab, direction)
	}
}

func (m *Model) cycleActiveLeaf() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.cycleLeaf(ts, tab, 1)
	}
}

func (m *Model) toggleChatActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.toggleChat(ts, tab)
	}
}

func (m *Model) resetActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.resetLeafRequest(ts, tab)
	}
}

func (m *Model) searchActive() {
	ts := m.currentTask()
	if ts == nil || m.hooks.TerminalSearch == nil {
		return
	}
	if tab, ok := m.selected(ts); ok && !m.effectiveChatPeek(ts, tab) {
		m.hooks.TerminalSearch(m.app, ts.taskID, tab.ID, m.selectedLeaf(ts, tab))
	}
}

func (m *Model) pageActive(direction int) {
	ts := m.currentTask()
	if ts == nil || m.hooks.TerminalPage == nil {
		return
	}
	if tab, ok := m.selected(ts); ok && !m.effectiveChatPeek(ts, tab) {
		m.hooks.TerminalPage(m.app, ts.taskID, tab.ID, m.selectedLeaf(ts, tab), direction)
	}
}

func (m *Model) handleKey(mods ui.Modifiers, key ui.Key) bool {
	if keys.For(m.app) == nil {
		keys.Init(m.app)
	}
	return keys.HandleTerminalKey(m.app, m.reg, mods, key)
}
