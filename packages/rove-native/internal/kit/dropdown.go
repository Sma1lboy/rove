package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

// Dropdown is a select-like button; build is read each time the menu opens.
func Dropdown(app *state.App, key string, label func() string, build func(*ui.Menu)) ui.Element {
	sz := Type(app)
	ink := func() s.Color { return app.Palette.Get().Ink }
	return ui.Box().Style(
		s.Height(32), s.Padding(0, 10), s.Radius(8), s.NoShrink(true), s.Direction(s.Horizontal),
		s.Gap(6), s.Align(s.Center), s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).PopoverMenuButton(build).Key(key).Role(ui.RoleButton).Label(label).Focusable().Children(func() {
		ui.Text(label).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(ink))
		icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}
