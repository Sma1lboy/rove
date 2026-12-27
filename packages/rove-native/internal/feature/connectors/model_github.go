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
			wasBusy := loginBusy(m.Github.Peek().Probe.Status)
			m.updateGithub(func(v *ghView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
					if v.Probe.Status == nil {
						v.Probe = githubProbe{Reason: markFailed, Message: v.Err}
					}
				} else {
					v.Err = ""
					v.Probe = probe
				}
			})
			if wasBusy && !loginBusy(m.Github.Peek().Probe.Status) && m.Selected.Peek() == "machines" {
				m.loadMachines()
			}
			m.afterStatus()
		})
	})
}

func (m *model) updateGithub(fn func(*ghView)) {
	v := m.Github.Peek()
	fn(&v)
	m.Github.Set(v)
}

// githubAct runs one write; a failure or {ok:false} is toasted, never retried.
func (m *model) githubAct(op string, args map[string]any, done func()) {
	if m.Github.Peek().Busy {
		return
	}
	m.updateGithub(func(v *ghView) { v.Busy = true })
	go func() {
		err := m.outcome(op, args, 20*time.Second)
		m.ui(func() {
			m.updateGithub(func(v *ghView) { v.Busy = false })
			if err != nil {
				kit.ToastError(m.ctx, err)
			} else if done != nil {
				done()
			}
			m.loadGithub()
		})
	}()
}

func (m *model) githubLogin() { m.githubAct("github.login", map[string]any{}, nil) }

func (m *model) githubCancel() {
	m.githubAct("github.login", map[string]any{"cancel": true}, nil)
}

func (m *model) githubLogout() {
	m.githubAct("github.logout", map[string]any{}, func() {
		m.updateGithub(func(v *ghView) { v.Confirming = false })
	})
}
