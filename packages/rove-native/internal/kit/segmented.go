package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

// Pick is one segment.
type Pick struct {
	Value string
	Label func() string
}

// Segmented is rove-web's segmented control. Call it inside a Dynamic that
// reads whatever value comes from.
func Segmented(app *state.App, key, value string, picks []Pick, onPick func(string)) ui.Element {
	sz := Type(app)
	return ui.Row().Style(
		s.Padding(2), s.Gap(2), s.Radius(12), s.BorderWidth(1), s.NoShrink(true),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		buttons := make([]ui.Element, len(picks))
		for i, pick := range picks {
			on := pick.Value == value
			hovered := ui.NewSignal(false)
			buttons[i] = ui.Box().Style(
				s.Height(26), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if on {
						return app.Palette.Get().Menu
					}
					return s.Transparent
				}),
			).Key(key + ":" + pick.Value).Role(ui.RoleButton).Label(pick.Label).Focusable().
				OnHover(hovered.Set).
				OnKey(func(ev ui.KeyEvent) bool {
					// Arrows move the choice and the focus, as in a radio group.
					step := 0
					switch ev.Key {
					case ui.KeyLeft, ui.KeyUp:
						step = -1
					case ui.KeyRight, ui.KeyDown:
						step = 1
					}
					if step == 0 || ev.Mods != 0 {
						return false
					}
					next := (i + step + len(picks)) % len(picks)
					buttons[next].Focus()
					onPick(picks[next].Value)
					return true
				}).
				OnClick(func() {
					if !on {
						onPick(pick.Value)
					}
				}).Children(func() {
				ui.Text(pick.Label).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color {
						if on || hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Muted
					}),
				)
			})
		}
	})
}
