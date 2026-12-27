package chat

import (
	"strings"

	"rove-native/internal/state"
)

func PrefillDraft(app *state.App, taskID, text string) bool {
	if taskID == "" {
		return false
	}
	modelsMu.Lock()
	m := models[app]
	if m == nil {
		m = New(app)
		models[app] = m
	}
	modelsMu.Unlock()
	if m.taskID == taskID && m.tabID != "" {
		m.SetDraft(appendPrompt(m.Draft.Peek(), text))
	} else {
		if m.prefill == nil {
			m.prefill = map[string]string{}
		}
		m.prefill[taskID] = appendPrompt(m.prefill[taskID], text)
	}
	app.Select(taskID)
	return true
}

func (m *Model) takePrefill(s *session) {
	text, ok := m.prefill[s.id]
	if !ok || s.tabID == "" {
		return
	}
	delete(m.prefill, s.id)
	m.SetDraft(appendPrompt(s.draft, text))
}

func appendPrompt(draft, text string) string {
	if existing := strings.TrimRight(draft, "\n "); existing != "" {
		return existing + "\n" + text
	}
	return text
}
