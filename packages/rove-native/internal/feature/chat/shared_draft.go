package chat

import "rove-native/internal/state"

// TabDraft and SetTabDraft let other features edit the draft a tab's composer
// holds, so there is only one. UI thread.
func TabDraft(app *state.App, taskID, tabID string) string {
	return draftModel(app).draftForTab(taskID, tabID)
}

func SetTabDraft(app *state.App, taskID, tabID, text string) {
	draftModel(app).setDraftForTab(taskID, tabID, text)
}

func draftModel(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = New(app)
		models[app] = m
	}
	return m
}
