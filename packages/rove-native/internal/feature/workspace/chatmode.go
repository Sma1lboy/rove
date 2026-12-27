package workspace

import (
	"rove-native/internal/bridge"
)

func (m *Model) chatKey(ts *taskState, tabID string) string {
	return ts.taskID + "::" + tabID
}

func (m *Model) canChat(tab Tab) bool {
	if tab.Kind != "engine" {
		return false
	}
	alive := tab.EngineAlive
	if alive == nil {
		alive = tab.Alive
	}
	return alive == nil || *alive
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
	if forced := ts.ForcedChat.Get(); !m.canChat(tab) && !(forced && tab.Kind == "engine") {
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
	if !m.canChat(tab) && !(ts.ForcedChat.Peek() && tab.Kind == "engine") {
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
	if ts.ForcedChat.Peek() {
		ts.ForcedChat.Set(false)
		ts.ChatSet.Set(true)
		ts.ChatOn.Set(false)
		return
	}
	if !m.canChat(tab) {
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
