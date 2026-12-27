package workspace

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const chatPanelID = "chat"

// chatBeside reports whether this task's chat opens in the side panel. Bots
// keep theirs in the main area.
func (m *Model) chatBeside(taskID string) bool {
	return m.app.ChatSidebar.Get() && !m.isBotTaskR(taskID)
}

func (m *Model) chatLit(ts *taskState, tab Tab) bool {
	if m.chatBeside(ts.taskID) {
		return m.app.RightPanel.Get() == chatPanelID
	}
	return m.effectiveChat(ts, tab)
}

func addChatPanel(r *feature.Registry, chatView func(*state.App, *feature.Registry, string, string, func() bool, func())) {
	r.AddPanel(feature.Panel{
		ID:    chatPanelID,
		Title: func() string { return i18n.T("workspace.chat") },
		View: func(app *state.App, r *feature.Registry) {
			ui.DynamicOn(func() [2]string {
				taskID := app.Selected.Get()
				if taskID == "" || managerFor(app, r).isBotTaskR(taskID) {
					return [2]string{}
				}
				tabID, _ := EngineTab(app, r, taskID)
				return [2]string{taskID, tabID}
			}, func(at [2]string) {
				if at[1] != "" {
					chatView(app, r, at[0], at[1], func() bool { return false }, nil)
				}
			})
		},
	})
}
