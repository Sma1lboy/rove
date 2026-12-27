package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

// MenuAction is one row of a MoreMenu.
type MenuAction struct {
	Label    string
	Danger   bool
	Disabled bool
	Checked  bool
	Run      func()
}

// MoreMenu is the "⋯" button; items is read each time the menu opens.
func MoreMenu(app *state.App, key string, label func() string, items func() []MenuAction) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999), s.NoShrink(true),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).PopoverMenuButton(func(menu *ui.Menu) {
		for _, item := range items() {
			row := menu.Item(item.Label).Disabled(item.Disabled)
			if item.Checked {
				row.Checked(true)
			}
			if item.Danger {
				row.Danger()
			}
			if item.Run != nil {
				row.OnClick(item.Run)
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Focusable().KeepFocus().Children(func() {
		icons.Icon("dots").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
}
