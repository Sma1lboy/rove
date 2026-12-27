package mods

import (
	"strings"
	"time"

	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
)

func (m *Model) confirmRemove() {
	id := m.RemoveID.Peek()
	for _, row := range m.Plugins.Peek().Rows {
		if row.ID == id {
			m.remove(row)
			return
		}
	}
	m.RemoveOpen.Set(false)
}

func (m *Model) openInstall(spec string) {
	m.Asking.Set(strings.TrimSpace(spec))
	m.DialogErr.Set("")
	m.InstallOpen.Set(true)
}

// askInstall confirms the spec typed into the form.
func (m *Model) askInstall() {
	if spec := strings.TrimSpace(m.InstallSpec.Peek()); spec != "" {
		m.openInstall(spec)
	}
}

func (m *Model) cancelInstall() {
	m.InstallOpen.Set(false)
}

func (m *Model) requestRemove(row shared.Row) {
	m.RemoveID.Set(row.ID)
	m.RemoveName.Set(shared.DisplayName(row))
	m.RemoveLinked.Set(row.Linked)
	m.DialogErr.Set("")
	m.RemoveOpen.Set(true)
}

func (m *Model) cancelRemove() {
	m.RemoveOpen.Set(false)
}

// act sends one write; a second one waits until it settles. Nothing retries.
func (m *Model) act(key, op string, args map[string]any, timeout time.Duration, done func(error)) {
	if m.busy() {
		return
	}
	m.BusyAction.Set(key)
	kit.Go(m.app, timeout, op, args, func(_ struct{}, err error) {
		m.BusyAction.Set("")
		done(err)
	})
}

func (m *Model) toast(err error) {
	if err != nil {
		kit.ToastError(m.ctx, err)
	}
}

func (m *Model) setEnabled(row shared.Row, enabled bool) {
	m.act("enable:"+row.ID, shared.OpSetEnabled, map[string]any{"id": row.ID, "enabled": enabled}, 20*time.Second, func(err error) {
		m.toast(err)
		m.loadPlugins()
	})
}

func (m *Model) setBuiltin(row shared.Builtin, installed bool) {
	m.act("builtin:"+row.ID, shared.OpSetBuiltinInstalled, map[string]any{"id": row.ID, "installed": installed}, 20*time.Second, func(err error) {
		m.toast(err)
		if err == nil && !installed && m.app.Page.Peek() == row.ID {
			m.app.Page.Set("")
		}
		m.loadBuiltins()
	})
}

func (m *Model) install(spec string) {
	m.DialogErr.Set("")
	m.act("install:"+spec, shared.OpInstall, map[string]any{"spec": spec}, 200*time.Second, func(err error) {
		if err != nil {
			m.DialogErr.Set(kit.ErrorText(err))
		} else {
			m.InstallOpen.Set(false)
			if strings.TrimSpace(m.InstallSpec.Peek()) == spec {
				m.InstallSpec.Set("")
			}
		}
		m.loadAll()
	})
}

func (m *Model) remove(row shared.Row) {
	m.DialogErr.Set("")
	m.act("remove:"+row.ID, shared.OpRemove, map[string]any{"id": row.ID}, 60*time.Second, func(err error) {
		if err != nil {
			m.DialogErr.Set(kit.ErrorText(err))
		} else {
			m.RemoveOpen.Set(false)
		}
		m.loadAll()
	})
}
