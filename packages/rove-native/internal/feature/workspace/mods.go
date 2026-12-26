package workspace

import (
	"context"
	"time"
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Panes []ModPane `json:"panes"`
		}
		err := m.do(ctx, "plugin.panes", nil, &reply)
		m.dispatch(func() {
			if err != nil {
				return
			}
			m.ModPanes.Set(reply.Panes)
		})
	}()
}

func (m *Model) openModPane(ts *taskState, paneID string) {
	taskID := ts.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			TabID string `json:"tabId"`
			Leaf  string `json:"leaf"`
		}
		err := m.do(ctx, "plugin.paneOpen", map[string]any{"taskId": taskID, "pane": paneID}, &reply)
		m.dispatch(func() {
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
	}()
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
