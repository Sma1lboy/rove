package routines

import (
	"context"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) replaceAutomation(id string, fn func(*Automation)) {
	m.List.Update(func(rep RoutinesReply) RoutinesReply {
		next := rep
		next.Automations = append([]Automation(nil), rep.Automations...)
		for i := range next.Automations {
			if next.Automations[i].ID == id {
				fn(&next.Automations[i])
				break
			}
		}
		return next
	})
}

func (m *Model) defaultVendorFor(a Automation) string {
	rep := m.List.Peek()
	if a.Repo != "" {
		if rep.DefaultTaskVendor != "" {
			return rep.DefaultTaskVendor
		}
		return rep.EngineFallback
	}
	if rep.DirectoryVendor != "" {
		return rep.DirectoryVendor
	}
	return rep.EngineFallback
}

func (m *Model) ToggleEnabled(id string) {
	key := "toggle:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	next := !auto.Enabled
	m.replaceAutomation(id, func(a *Automation) { a.Enabled = next })
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.setEnabled", map[string]any{"id": id, "enabled": next}, nil)
		m.post(func() {
			if err != nil {
				m.replaceAutomation(id, func(a *Automation) {
					if a.Enabled == next {
						a.Enabled = auto.Enabled
					}
				})
				msgKey := "routines.enableFailed"
				if auto.Enabled {
					msgKey = "routines.disableFailed"
				}
				msg := fill(msgKey, "name", auto.Name, "error", kit.ErrorText(err))
				m.Notice.Set(msg)
				kit.Toast(m.ctx, "error", msg)
			} else {
				m.Notice.Set("")
				m.Refresh()
				if m.Selected.Peek() == id {
					m.RefreshRuns(id)
				}
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func (m *Model) RunNow(id string) {
	key := "run:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	m.Notice.Set(fill("routines.running", "name", auto.Name))
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Status string `json:"status"`
		}
		err := m.do(ctx, "routine.runNow", map[string]any{"id": id}, &reply)
		m.post(func() {
			if err != nil {
				m.Notice.Set("")
				kit.Toast(m.ctx, "error", m.writeFailed(fill("routines.runFailed", "name", auto.Name, "error", kit.ErrorText(err)), err, func() {
					m.Refresh()
					if m.Selected.Peek() == id {
						m.RefreshRuns(id)
					}
				}))
			} else {
				status := reply.Status
				if status == "" {
					status = "dispatched"
				}
				m.Notice.Set(fill("routines.ranWith", "name", auto.Name, "status", statusLabel(status)))
				m.Refresh()
				if m.Selected.Peek() == id {
					m.RefreshRuns(id)
				}
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func statusLabel(status string) string {
	return i18n.Peek("routines.status." + status)
}

func (m *Model) RequestDelete() {
	id := m.Selected.Peek()
	if id == "" {
		return
	}
	m.DeleteOpen.Set(true)
}

func (m *Model) DeleteCurrent() {
	id := m.Selected.Peek()
	if id == "" {
		return
	}
	key := "delete:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.delete", map[string]any{"id": id}, nil)
		m.post(func() {
			m.DeleteOpen.Set(false)
			if err != nil {
				kit.Toast(m.ctx, "error", fill("routines.deleteFailed", "name", auto.Name, "error", kit.ErrorText(err)))
			} else {
				m.Selected.Set("")
				m.Notice.Set("")
				m.Runs.Set(nil)
				m.RunsFor.Set("")
				m.RunsLoaded.Set(false)
				m.Refresh()
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func (m *Model) OpenRun(taskID, tabID string) {
	if taskID == "" {
		return
	}
	live := false
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == taskID && !t.Deleting {
			live = true
			break
		}
	}
	if !live {
		m.Notice.Set(i18n.Peek("routines.removedTask"))
		return
	}
	m.app.Page.Set("")
	m.app.Selected.Set(taskID)
}
