package connectors

import (
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *model) loadMachines() {
	m.ui(func() { m.updateMachines(func(v *machinesView) { v.Refreshing = true }) })
	m.loadGithub()
	m.schedule("machines", func() {
		var list machinesList
		err := m.call("machines.list", map[string]any{}, &list, 15*time.Second)
		if err != nil {
			m.ui(func() {
				m.updateMachines(func(v *machinesView) {
					v.Loaded = true
					v.Err = kit.ErrorText(err)
					v.Refreshing = false
				})
			})
			return
		}
		probes := map[string]githubProbe{}
		for _, row := range list.Machines {
			if row.State != "online" {
				continue
			}
			var probe githubProbe
			pErr := m.call("github.status", map[string]any{"machine": row.Alias}, &probe, 15*time.Second)
			if pErr != nil {
				probe = githubProbe{Reason: "failed", Message: kit.ErrorText(pErr)}
			}
			probes[row.Alias] = probe
		}
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Loaded = true
				v.Err = ""
				v.Rows = list.Machines
				v.Probes = probes
				v.Refreshing = false
			})
		})
	})
}

func (m *model) updateMachines(fn func(*machinesView)) {
	v := m.Machines.Peek()
	if v.Probes == nil {
		v.Probes = map[string]githubProbe{}
	}
	fn(&v)
	m.Machines.Set(v)
}

func (m *model) probeMachine(alias string) {
	go func() {
		var probe githubProbe
		err := m.call("github.status", map[string]any{"machine": alias}, &probe, 15*time.Second)
		if err != nil {
			probe = githubProbe{Reason: "failed", Message: kit.ErrorText(err)}
		}
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Probes[alias] = probe
			})
		})
	}()
}

func (m *model) machineSync(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "sync:" + alias; v.Error = ""; v.Notice = "" })
	go func() {
		err := m.outcome("github.sync", map[string]any{"machine": alias}, 30*time.Second)
		m.ui(func() {
			rove := ""
			if st := statusOf(m.Github.Peek().Probe); st != nil && st.Account != nil {
				rove = *st.Account
			}
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Notice = fillT("connectors.githubMachineSynced", "machine", alias, "login", rove)
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineLogin(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "login:" + alias; v.Error = "" })
	args := map[string]any{"machine": alias}
	go func() {
		err := m.outcome("github.login", args, 20*time.Second)
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineCancel(alias string) {
	if m.Machines.Peek().Busy != "" {
		return
	}
	m.updateMachines(func(v *machinesView) { v.Busy = "cancel:" + alias })
	go func() {
		err := m.outcome("github.login", map[string]any{"machine": alias, "cancel": true}, 20*time.Second)
		m.ui(func() {
			m.updateMachines(func(v *machinesView) {
				v.Busy = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.probeMachine(alias)
		})
	}()
}

func (m *model) machineAddOpen() {
	m.MachineAddTarget.Set("")
	m.MachineAddError.Set("")
	m.MachineAddBusy.Set(false)
	m.MachineAddOpen.Set(true)
}

func (m *model) machineAddClose() {
	if m.MachineAddBusy.Peek() {
		return
	}
	m.MachineAddOpen.Set(false)
	m.MachineAddError.Set("")
}

func (m *model) machineHostKeyClose() {
	if m.MachineAddBusy.Peek() {
		return
	}
	m.MachineHostKeyOpen.Set(false)
	m.MachineHostKey.Set(nil)
	m.MachineAddError.Set("")
}

func (m *model) machineAdd() {
	target := strings.TrimSpace(m.MachineAddTarget.Peek())
	if target == "" || m.MachineAddBusy.Peek() {
		return
	}
	m.machineAddRequest(target, nil)
}

func (m *model) machineTrust() {
	step := m.MachineHostKey.Peek()
	if step == nil || m.MachineAddBusy.Peek() {
		return
	}
	target := step.Target
	if target == "" {
		target = strings.TrimSpace(m.MachineAddTarget.Peek())
	}
	m.MachineHostKeyOpen.Set(false)
	m.machineAddRequest(target, step.Fingerprints)
}

func (m *model) machineAddRequest(target string, trust []string) {
	if target == "" || m.MachineAddBusy.Peek() {
		return
	}
	args := map[string]any{"target": target}
	if len(trust) > 0 {
		args["trust"] = trust
	}
	m.MachineAddBusy.Set(true)
	m.MachineAddError.Set("")
	go func() {
		var step machineAddStep
		err := m.call("machines.add", args, &step, 90*time.Second)
		m.ui(func() {
			m.MachineAddBusy.Set(false)
			if err != nil {
				m.MachineAddError.Set(fillT("connectors.machinesAddFailed", "reason", kit.ErrorText(err)))
				return
			}
			switch step.Step {
			case "added":
				m.MachineAddOpen.Set(false)
				m.MachineAddError.Set("")
				m.MachineAddTarget.Set("")
				label := step.Alias
				if label == "" {
					label = target
				}
				m.updateMachines(func(v *machinesView) {
					v.Notice = fillT("connectors.machinesAdded", "machine", label)
					v.Error = ""
				})
				m.loadMachines()
			case "host-key":
				if len(trust) > 0 && strings.Join(trust, "\x00") == strings.Join(step.Fingerprints, "\x00") {
					m.MachineAddError.Set(fillT("connectors.machinesAddFailed", "reason", i18n.Peek("connectors.machinesHostKey")))
					return
				}
				if step.Target == "" {
					step.Target = target
				}
				m.MachineHostKey.Set(&step)
				m.MachineHostKeyOpen.Set(true)
			default:
				reason := step.Reason
				if reason == "" {
					reason = step.Detail
				}
				if reason == "" {
					reason = i18n.Peek("connectors.unknownError")
				}
				m.MachineAddError.Set(fillT("connectors.machinesAddFailed", "reason", reason))
			}
		})
	}()
}

func (m *model) machineRenameOpen(alias, name string) {
	m.MachineRenameID.Set(alias)
	m.MachineRenameName.Set(name)
	m.MachineRenameError.Set("")
	m.MachineRenameBusy.Set(false)
	m.MachineRenameOpen.Set(true)
}

func (m *model) machineRenameClose() {
	if m.MachineRenameBusy.Peek() {
		return
	}
	m.MachineRenameOpen.Set(false)
	m.MachineRenameError.Set("")
}

func (m *model) machineRenameSave() {
	alias := m.MachineRenameID.Peek()
	name := strings.TrimSpace(m.MachineRenameName.Peek())
	if alias == "" || name == "" || m.MachineRenameBusy.Peek() {
		return
	}
	m.MachineRenameBusy.Set(true)
	m.MachineRenameError.Set("")
	go func() {
		err := m.outcome("machines.rename", map[string]any{"machine": alias, "name": name}, 20*time.Second)
		m.ui(func() {
			m.MachineRenameBusy.Set(false)
			if err != nil {
				m.MachineRenameError.Set(fillT("connectors.machinesRenameFailed", "error", kit.ErrorText(err)))
				return
			}
			m.MachineRenameOpen.Set(false)
			m.MachineRenameError.Set("")
			m.updateMachines(func(v *machinesView) { v.Error = ""; v.Notice = "" })
			m.loadMachines()
		})
	}()
}

func (m *model) machineRemoveOpen(alias, name string) {
	m.MachineRemoveID.Set(alias)
	m.MachineRemoveName.Set(name)
	m.MachineRemoveError.Set("")
	m.MachineRemoveBusy.Set(false)
	m.MachineRemoveOpen.Set(true)
}

func (m *model) machineRemoveClose() {
	if m.MachineRemoveBusy.Peek() {
		return
	}
	m.MachineRemoveOpen.Set(false)
	m.MachineRemoveError.Set("")
}

func (m *model) machineRemoveSave() {
	alias := m.MachineRemoveID.Peek()
	name := m.MachineRemoveName.Peek()
	if alias == "" || m.MachineRemoveBusy.Peek() {
		return
	}
	m.MachineRemoveBusy.Set(true)
	m.MachineRemoveError.Set("")
	go func() {
		var reply struct {
			ToldHost *bool `json:"toldHost"`
		}
		err := m.call("machines.remove", map[string]any{"machine": alias}, &reply, 30*time.Second)
		m.ui(func() {
			m.MachineRemoveBusy.Set(false)
			if err != nil {
				m.MachineRemoveError.Set(fillT("connectors.machinesRemoveFailed", "error", kit.ErrorText(err)))
				return
			}
			m.MachineRemoveOpen.Set(false)
			m.MachineRemoveError.Set("")
			noticeKey := "connectors.machinesRemoved"
			if reply.ToldHost != nil && !*reply.ToldHost {
				noticeKey = "connectors.machinesRemovedUntold"
			}
			m.updateMachines(func(v *machinesView) {
				v.Error = ""
				v.Notice = fillT(noticeKey, "machine", name)
			})
			m.loadMachines()
		})
	}()
}
