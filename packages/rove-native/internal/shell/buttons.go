package shell

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type toolButton struct {
	key     string
	icon    func() string
	label   func() string
	size    float32
	active  func() bool
	enabled func() bool
	dot     func() bool
	click   func()
}

func named(icon string) func() string { return func() string { return icon } }

func iconButton(app *state.App, key, iconName string, label func() string, active func() bool, onClick func()) ui.Element {
	return toolButton{key: key, icon: named(iconName), label: label, active: active, click: onClick}.view(app)
}

func (b toolButton) view(app *state.App) ui.Element {
	hovered := ui.NewSignal(false)
	isActive := func() bool { return b.active != nil && b.active() }
	isEnabled := func() bool { return b.enabled == nil || b.enabled() }
	isHovered := func() bool { return hovered.Get() && isEnabled() }
	size := b.size
	if size == 0 {
		size = 16
	}
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999), s.NoShrink(true),
		s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if isActive() {
				return p.AccentSoft
			}
			if isHovered() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.Opacity(func() float32 {
			if !isEnabled() {
				return 0.35
			}
			return 1
		}),
	).OnHover(hovered.Set).OnClick(func() {
		if isEnabled() {
			b.click()
		}
	}).Key(b.key).Role(ui.RoleButton).Label(b.label).Tooltip(b.label).Children(func() {
		ui.Dynamic(func() {
			icons.Icon(b.icon()).Style(
				s.Width(size), s.Height(size),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if isActive() {
						return p.Accent.Mix(p.Ink, 0.15)
					}
					if isHovered() {
						return p.Ink
					}
					return p.Subtle
				}),
			)
		})
		if b.dot != nil {
			ui.Show(b.dot, func() {
				ui.Box().Style(
					s.Position(s.Absolute), s.Top(3), s.Right(3),
					s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
					s.Background(func() s.Color { return app.Palette.Get().Accent }),
				)
			}, func() {})
		}
	})
}
