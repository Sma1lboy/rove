package connectors

import (
	"time"

	"rove-native/internal/kit"
)

func (m *model) loadGithub() {
	m.schedule("github", func() {
		var probe githubProbe
		err := m.call("github.status", map[string]any{}, &probe, 15*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Probe = probe
				}
			})
			m.afterStatus()
		})
	})
}

func (m *model) updateGithub(fn func(*ghView)) {
	v := m.Github.Peek()
	fn(&v)
	m.Github.Set(v)
}

func (m *model) loginBusy() bool {
	if loginBusy(statusOf(m.Github.Peek().Probe)) {
		return true
	}
	for _, p := range m.Machines.Peek().Probes {
		if loginBusy(statusOf(p)) {
			return true
		}
	}
	return false
}

func statusOf(p githubProbe) *githubStatus { return p.Status }

func (m *model) githubLogin() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true; v.Error = "" })
	go func() {
		err := m.outcome("github.login", map[string]any{}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}

func (m *model) githubCancel() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true })
	go func() {
		err := m.outcome("github.login", map[string]any{"cancel": true}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}

func (m *model) githubLogout() {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true; v.Error = ""; v.Confirming = false })
	go func() {
		err := m.outcome("github.logout", map[string]any{}, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadGithub()
		})
	}()
}
