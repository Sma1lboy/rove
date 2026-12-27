package mods

import (
	"context"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
)

func (m *Model) openMenuOther(plugin, pane, key string) {
	key = plugin + "/" + pane + "/" + key
	if sig, ok := m.MenuOther[key]; ok {
		sig.Set(true)
		return
	}
	sig := ui.NewSignal(true)
	m.MenuOther[key] = sig
}

func (m *Model) closeMenuOther(plugin, pane, key string) {
	if sig, ok := m.MenuOther[plugin+"/"+pane+"/"+key]; ok {
		sig.Set(false)
	}
}

func (m *Model) menuOtherOpen(plugin, pane, key string) bool {
	if sig, ok := m.MenuOther[plugin+"/"+pane+"/"+key]; ok {
		return sig.Get()
	}
	return false
}

func (m *Model) menuOpenSignal(plugin, pane, key string) *ui.Signal[bool] {
	id := plugin + "/" + pane + "/" + key
	if sig, ok := m.MenusOpen[id]; ok {
		return sig
	}
	sig := ui.NewSignal(false)
	m.MenusOpen[id] = sig
	return sig
}

func (m *Model) anyMenuOpen() bool {
	for _, sig := range m.MenusOpen {
		if sig.Peek() {
			return true
		}
	}
	return false
}

func (m *Model) moveCursor(delta int) {
	if c := ui.Current(); c != nil && c.FocusTakesText() {
		return
	}
	if m.anyMenuOpen() {
		return
	}
	controls := shared.Controls(m.focusPanes())
	if len(controls) == 0 {
		return
	}
	next := shared.MoveCursor(controls, m.Cursor.Peek(), delta)
	if next.ID() == "" {
		return
	}
	m.Cursor.Set(next.ID())
}

func (m *Model) sendControl(op string, args map[string]any) {
	m.Err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err := m.request(ctx, op, args, nil)
		cancel()
		m.ui(func() {
			if err != nil {
				m.Err.Set(tf("mods.pane.pressFailed", "reason", kit.ErrorText(err)))
			}
		})
	}()
}

func (m *Model) press(plugin, pane, key string) {
	m.sendControl("mod.press", map[string]any{"plugin": plugin, "pane": pane, "key": key})
}

func (m *Model) submit(plugin, pane, key, value string) {
	m.sendControl("mod.submit", map[string]any{"plugin": plugin, "pane": pane, "key": key, "value": value})
}

func (m *Model) draft(plugin, pane, key, initial string) *ui.Signal[string] {
	id := plugin + "/" + pane + "/" + key
	if sig, ok := m.Drafts[id]; ok {
		return sig
	}
	sig := ui.NewSignal(initial)
	m.Drafts[id] = sig
	return sig
}

func (m *Model) focusPanes() []shared.Pane {
	focus := m.app.ModFocus.Peek()
	if focus == "" {
		return nil
	}
	var out []shared.Pane
	for _, pane := range m.app.ModPanes.Peek() {
		if pane.Plugin == focus {
			out = append(out, pane)
		}
	}
	return out
}

type paneOwner struct {
	Plugin string
	Name   string
	Count  int
}

func (m *Model) paneOwners() []paneOwner {
	seen := map[string]int{}
	order := make([]paneOwner, 0, 4)
	for _, pane := range m.app.ModPanes.Peek() {
		if idx, ok := seen[pane.Plugin]; ok {
			order[idx].Count++
			continue
		}
		seen[pane.Plugin] = len(order)
		order = append(order, paneOwner{Plugin: pane.Plugin, Name: pane.Name, Count: 1})
	}
	for i := range order {
		if order[i].Name == "" {
			order[i].Name = order[i].Plugin
		}
	}
	return order
}
