package connectors

import (
	"strings"
	"time"

	"rove-native/internal/kit"
)

func (m *model) loadE2B() {
	m.schedule("e2b", func() {
		var status e2bStatus
		err := m.call("e2b.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Have = true
					v.Status = status
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) updateE2B(fn func(*e2bView)) {
	v := m.E2B.Peek()
	fn(&v)
	m.E2B.Set(v)
}

func (m *model) e2bConnect() {
	if m.E2B.Peek().Busy {
		return
	}
	key := strings.TrimSpace(m.E2BKey.Peek())
	if key == "" {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = "" })
	go func() {
		var status e2bStatus
		err := m.call("e2b.connect", map[string]any{"apiKey": key}, &status, 30*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Err = ""
				v.Loaded = true
				v.Have = true
				v.Status = status
			})
			if err == nil {
				m.E2BKey.Set("")
			}
			m.afterStatus()
		})
	}()
}

func (m *model) e2bGithub(allow bool) {
	if m.E2B.Peek().Busy {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = "" })
	go func() {
		var status e2bStatus
		err := m.call("e2b.github", map[string]any{"allow": allow}, &status, 20*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Status = status
			})
			m.afterStatus()
		})
	}()
}

func (m *model) e2bDisconnect() {
	if m.E2B.Peek().Busy {
		return
	}
	m.updateE2B(func(v *e2bView) { v.Busy = true; v.Error = "" })
	go func() {
		var status e2bStatus
		err := m.call("e2b.disconnect", map[string]any{}, &status, 20*time.Second)
		m.ui(func() {
			m.updateE2B(func(v *e2bView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Confirming = false
				v.Status = status
			})
			m.loadE2B()
		})
	}()
}
