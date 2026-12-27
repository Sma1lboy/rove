package workspace

import (
	"time"

	"rove-native/internal/kit"
)

type ModPane struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Placement string `json:"placement"`
}

func (m *Model) ensureModPanes() {
	if m.modsAsked || !m.app.IsOpen() {
		return
	}
	m.modsAsked = true
	kit.Go(m.app, 10*time.Second, "plugin.panes", nil, func(reply struct {
		Panes []ModPane `json:"panes"`
	}, err error) {
		if err != nil {
			return
		}
		m.ModPanes.Set(reply.Panes)
	})
}

func (m *Model) openModPane(ts *taskState, paneID string) {
	taskID := ts.taskID
	kit.Go(m.app, 20*time.Second, "plugin.paneOpen", map[string]any{"taskId": taskID, "pane": paneID}, func(reply struct {
		TabID string `json:"tabId"`
		Leaf  string `json:"leaf"`
	}, err error) {
		if err != nil {
			m.fail(err)
			return
		}
		if cur := m.tasks[taskID]; cur != nil {
			if reply.TabID != "" {
				cur.pendingSelect = reply.TabID
			}
			m.refreshTask(cur, true)
		}
	})
}

func modPanesEqual(a, b []ModPane) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
