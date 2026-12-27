package mods

import (
	"context"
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
	m.InstallSpec.Set(strings.TrimSpace(spec))
	m.InstallOpen.Set(true)
	m.Err.Set("")
}

func (m *Model) cancelInstall() {
	m.InstallOpen.Set(false)
}

func (m *Model) requestRemove(row shared.Row) {
	m.RemoveID.Set(row.ID)
	m.RemoveName.Set(shared.DisplayName(row))
	m.RemoveLinked.Set(row.Linked)
	m.RemoveOpen.Set(true)
	m.Err.Set("")
}

func (m *Model) cancelRemove() {
	m.RemoveOpen.Set(false)
}

func (m *Model) setEnabled(row shared.Row, enabled bool) {
	if m.busy() {
		return
	}
	key := "enable:" + row.ID
	m.BusyAction.Set(key)
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := shared.SetEnabled(ctx, shared.RequestFunc(m.request), row.ID, enabled)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(kit.ErrorText(err))
			}
			m.loadPlugins()
		})
	}()
}

func (m *Model) setBuiltin(row shared.Builtin, installed bool) {
	if m.busy() {
		return
	}
	key := "builtin:" + row.ID
	m.BusyAction.Set(key)
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := shared.SetBuiltinInstalled(ctx, shared.RequestFunc(m.request), row.ID, installed)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(kit.ErrorText(err))
			} else if !installed && m.app.Page.Peek() == row.ID {
				m.app.Page.Set("")
			}
			m.loadBuiltins()
		})
	}()
}

func (m *Model) install(spec string) {
	spec = strings.TrimSpace(spec)
	if !shared.ValidSpec(spec) {
		m.Err.Set(shared.SpecInvalid())
		return
	}
	if m.busy() {
		return
	}
	key := "install:" + spec
	m.BusyAction.Set(key)
	m.Err.Set("")
	m.Notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Second)
		err := shared.Install(ctx, shared.RequestFunc(m.request), spec)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(kit.ErrorText(err))
			} else {
				m.InstallOpen.Set(false)
				m.InstallSpec.Set("")
				m.Notice.Set(tf("mods.notice.installed", "spec", spec))
			}
			m.loadPlugins()
			m.loadBuiltins()
			m.loadMarket()
		})
	}()
}

func (m *Model) remove(row shared.Row) {
	if m.busy() {
		return
	}
	key := "remove:" + row.ID
	name := shared.DisplayName(row)
	m.BusyAction.Set(key)
	m.Err.Set("")
	m.Notice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		err := shared.Remove(ctx, shared.RequestFunc(m.request), row.ID)
		cancel()
		m.ui(func() {
			m.BusyAction.Set("")
			if err != nil {
				m.Err.Set(kit.ErrorText(err))
			} else {
				m.RemoveOpen.Set(false)
				m.Notice.Set(tf("mods.notice.removed", "name", name))
			}
			m.loadPlugins()
			m.loadBuiltins()
			m.loadMarket()
		})
	}()
}
