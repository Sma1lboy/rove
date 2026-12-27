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
		s.Padding(3), s.Gap(2), s.Radius(12), s.BorderWidth(1), s.NoShrink(true),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		for _, pick := range picks {
			on := pick.Value == value
			hovered := ui.NewSignal(false)
			choose := func() {
				if !on {
					onPick(pick.Value)
				}
			}
			ui.Box().Style(
				s.Height(26), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Shadow(func() s.BoxShadow {
					var alpha float32
					switch {
					case on && app.Palette.Get().Dark:
						alpha = 0.45
					case on:
						alpha = 0.14
					}
					return s.BoxShadow{Y: 1, Blur: 3, Color: s.RGBA(0, 0, 0, alpha)}
				}),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if on {
						return app.Palette.Get().Menu
					}
					return s.Transparent
				}),
			).Key(key + ":" + pick.Value).Role(ui.RoleButton).Label(pick.Label).Focusable().
				OnHover(hovered.Set).
				OnClick(choose).OnKey(activate(choose)).Children(func() {
				ui.Text(pick.Label).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color {
						if on || hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}),
				)
			})
		}
	})
}
