package chat

import (
	"strings"

	"rove-native/internal/state"
)

func PrefillDraft(app *state.App, taskID, text string) bool {
	modelsMu.Lock()
	m := models[app]
	modelsMu.Unlock()
	if m == nil || taskID == "" {
		return false
	}
	if existing := strings.TrimRight(m.DraftFor(taskID), "\n "); existing != "" {
		text = existing + "\n" + text
	}
	m.SetDraftFor(taskID, text)
	app.Select(taskID)
	return true
}
