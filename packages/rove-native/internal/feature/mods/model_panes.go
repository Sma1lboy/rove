package mods

import (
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

// sendControl sends one pane control at a time, as rove-web does; another
// while it is out is dropped, so a double press cannot write twice.
func (m *Model) sendControl(op string, args map[string]any, done func()) {
	if m.pressing {
		return
	}
	m.pressing = true
	kit.Go(m.app, 20*time.Second, op, args, func(_ struct{}, err error) {
		m.pressing = false
		if err != nil {
			kit.Toast(m.ctx, "error", kit.ErrorText(err))
		} else if done != nil {
			done()
		}
	})
}

func (m *Model) press(plugin, pane, key string) {
	m.sendControl("mod.press", map[string]any{"plugin": plugin, "pane": pane, "key": key}, nil)
}

// submit keeps the typed text until the mod took it; text typed since stays.
func (m *Model) submit(plugin, pane, key, initial string, sig *ui.Signal[string], saved func()) {
	value := sig.Peek()
	m.sendControl("mod.submit", map[string]any{"plugin": plugin, "pane": pane, "key": key, "value": value}, func() {
		if sig.Peek() != value {
			return
		}
		sig.Set(initial)
		if saved != nil {
			saved()
		}
	})
}

func (m *Model) draft(plugin, pane, key, initial string) *ui.Signal[string] {
	// A new value from the mod replaces the draft.
	id := plugin + "/" + pane + "/" + key + "\x00" + initial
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
