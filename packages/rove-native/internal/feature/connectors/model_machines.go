package connectors

import (
	"sync"
	"time"

	"rove-native/internal/kit"
)

func (m *model) loadMachines() {
	m.updateMachines(func(v *machinesView) { v.Refreshing = true })
	m.loadGithub()
	m.schedule("machines", func() { m.listMachines(true) })
}

// pollMachines re-reads the list and probes only machines not probed yet.
func (m *model) pollMachines() {
	m.schedule("machines-poll", func() { m.listMachines(false) })
}

func (m *model) listMachines(probeAll bool) {
	var list machinesList
	if err := m.call("machines.list", map[string]any{}, &list, 15*time.Second); err != nil {
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Loaded = true
				v.Err = kit.ErrorText(err)
				v.Refreshing = false
			})
		})
		return
	}
	var wg sync.WaitGroup
	if probeAll {
		for _, row := range list.Machines {
			if row.State == "online" {
				wg.Add(1)
				go func() {
					defer wg.Done()
					m.probeNow(row.Alias)
				}()
			}
		}
	}
	m.ui(func() {
		m.updateMachines(func(v *machinesView) {
			v.Loaded = true
			v.Err = ""
			v.Rows = list.Machines
		})
		if probeAll {
			return
		}
		for _, row := range list.Machines {
			if _, seen := m.Machines.Peek().Probes[row.Alias]; row.State == "online" && !seen {
				m.probeMachine(row.Alias)
			}
		}
	})
	wg.Wait()
	if probeAll {
		m.ui(func() { m.updateMachines(func(v *machinesView) { v.Refreshing = false }) })
	}
}

func (m *model) updateMachines(fn func(*machinesView)) {
	v := m.Machines.Peek()
	if v.Probes == nil {
		v.Probes = map[string]githubProbe{}
	}
	fn(&v)
	m.Machines.Set(v)
}

func (m *model) probeMachine(alias string) { go m.probeNow(alias) }

func (m *model) probeNow(alias string) {
	var probe githubProbe
	err := m.call("github.status", map[string]any{"machine": alias}, &probe, 15*time.Second)
	m.ui(func() {
		old := m.Machines.Peek().Probes[alias]
		if err != nil {
			if old.Status != nil {
				return
			}
			probe = githubProbe{Reason: markFailed, Message: kit.ErrorText(err)}
		}
		m.updateMachines(func(v *machinesView) { v.Probes[alias] = probe })
		if loginBusy(old.Status) && !loginBusy(probe.Status) {
			m.loadMachines()
		}
	})
}

// machineAct runs one write on a machine; a failure or {ok:false} is toasted.
func (m *model) machineAct(alias, op string, args map[string]any, done func()) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = alias })
	go func() {
		err := m.outcome(op, args, 30*time.Second)
		m.ui(func() {
			m.updateMachines(func(v *machinesView) { v.Busy = "" })
			if err != nil {
				kit.ToastError(m.ctx, err)
			} else if done != nil {
				done()
			}
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineSync(alias string) {
	m.machineAct(alias, "github.sync", map[string]any{"machine": alias}, func() {
		kit.Toast(m.ctx, "", fillT("connectors.githubMachineSynced", "machine", alias, "login", m.roveLogin()))
	})
}

func (m *model) machineLogin(alias string) {
	m.machineAct(alias, "github.login", map[string]any{"machine": alias}, nil)
}

func (m *model) machineCancel(alias string) {
	m.machineAct(alias, "github.login", map[string]any{"machine": alias, "cancel": true}, nil)
}
