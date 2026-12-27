package workspace

import (
	"cmp"
	"slices"

	"rove-native/internal/bridge"
)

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
	if forced := ts.ForcedChat.Get(); !m.canChat(ts.taskID, tab) && !(forced && tab.Kind == "engine") {
		return false
	}
	if m.isBotTaskR(ts.taskID) {
		if ts.ChatSet.Get() {
			return ts.ChatOn.Get()
		}
		return true
	}
	if m.app.ChatSidebar.Get() {
		return false
	}
	if !slices.Contains(m.app.ChatModes.Get(), ts.taskID) {
		return false
	}
	ts.ChatEmptyRev.Get()
	return !ts.chatEmpty[tab.ID]
}

func (m *Model) effectiveChatPeek(ts *taskState, tab Tab) bool {
	if !m.canChat(ts.taskID, tab) && !(ts.ForcedChat.Peek() && tab.Kind == "engine") {
		return false
	}
	if m.isBotTask(ts.taskID) {
		if ts.ChatSet.Peek() {
			return ts.ChatOn.Peek()
		}
		return true
	}
	if m.app.ChatSidebar.Peek() {
		return false
	}
	if !slices.Contains(m.app.ChatModes.Peek(), ts.taskID) {
		return false
	}
	return !ts.chatEmpty[tab.ID]
}

func (m *Model) toggleChat(ts *taskState, tab Tab) {
	if ts.ForcedChat.Peek() {
		ts.ForcedChat.Set(false)
		ts.ChatSet.Set(true)
		ts.ChatOn.Set(false)
		return
	}
	if !m.canChat(ts.taskID, tab) {
		return
	}
	bot := m.isBotTask(ts.taskID)
	if !bot && m.app.ChatSidebar.Peek() {
		if m.app.RightPanel.Peek() == chatPanelID {
			m.app.RightPanel.Set("")
		} else {
			m.app.RightPanel.Set(chatPanelID)
		}
		return
	}
	if m.effectiveChatPeek(ts, tab) {
		if bot {
			ts.ChatSet.Set(true)
			ts.ChatOn.Set(false)
		} else {
			m.app.SetChatMode(ts.taskID, false)
		}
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
	m.app.SetChatMode(ts.taskID, true)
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
