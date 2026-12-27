package workspace

import (
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

// ShowChat turns the chat view on for a task, for a session whose engine has ended too.
func ShowChat(app *state.App, r *feature.Registry, taskID, tabID string) {
	m := managerFor(app, r)
	ts := m.taskState(taskID)
	ts.ForcedChat.Set(true)
	delete(ts.chatEmpty, tabID)
	ts.ChatEmptyRev.Set(ts.ChatEmptyRev.Peek() + 1)
	ts.ChatSet.Set(true)
	ts.ChatOn.Set(true)
	switch {
	case tabID != "":
		SelectTab(app, r, taskID, tabID)
	case len(ts.tabs) > 0:
		m.selectAgent(ts)
	default:
		ts.wantAgent = true
	}
}

// selectAgent leaves a tab with no conversation for the first that has one.
func (m *Model) selectAgent(ts *taskState) {
	if t, ok := m.selected(ts); ok && t.Kind == "engine" {
		return
	}
	for _, t := range ts.tabs {
		if t.Kind == "engine" {
			m.selectTab(ts, t.ID)
			return
		}
	}
}
