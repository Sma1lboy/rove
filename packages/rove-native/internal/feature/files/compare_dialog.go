package files

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type compareAsk struct {
	title, body, confirm string
	danger, busy         bool
	run                  func(*compareAsk)
}

func (m *Model) compareShow(ask *compareAsk) {
	m.cmp.ask = ask
	m.cmp.askOpen.Set(m.cmp.visible)
	if !m.cmp.visible {
		m.cmp.ask = nil
	}
}

func (m *Model) compareDialog(app *state.App) {
	c := m.cmp
	current := func() compareAsk {
		c.rev.Get()
		if c.ask == nil {
			return compareAsk{}
		}
		return *c.ask
	}
	kit.Dialog(c.askOpen, func(panel ui.Element) {
		sz := kit.Type(app)
		panel.Label(func() string { return current().title }).Style(kit.Panel(app, 420))
		ui.Text(func() string { return current().title }).Style(s.FontSize(sz.Title), s.FontWeight(s.Bold), s.Wrap(true),
			compareInk(app, func(p theme.Palette) s.Color { return p.Ink }))
		ui.Text(func() string { return current().body }).Style(s.FontSize(sz.Body), s.LineHeight(1.5), s.Wrap(true),
			compareInk(app, func(p theme.Palette) s.Color { return p.Muted }))
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Justify(s.End)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "compare-dialog-cancel", Label: func() string { return i18n.T("kit.cancel") }, Height: 32, OnClick: func() { c.askOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "compare-dialog-confirm", Height: 32,
				Label: func() string { return current().confirm },
				ToneFunc: func() kit.Tone {
					if current().danger {
						return kit.Danger
					}
					return kit.Primary
				},
				Disabled: func() bool { return current().busy },
				OnClick: func() {
					ask := c.ask
					if ask == nil || ask.busy {
						return
					}
					ask.busy = true
					m.compareBump()
					ask.run(ask)
				}}).AutoFocus()
		})
	})
}
