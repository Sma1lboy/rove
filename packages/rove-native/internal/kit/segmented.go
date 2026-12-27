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
	return segmented(app, key, value, picks, onPick, false)
}

// SegmentedFill is Segmented across the whole width, its segments equal.
func SegmentedFill(app *state.App, key, value string, picks []Pick, onPick func(string)) ui.Element {
	return segmented(app, key, value, picks, onPick, true)
}

func segmented(app *state.App, key, value string, picks []Pick, onPick func(string), fill bool) ui.Element {
	sz := Type(app)
	row := ui.Row().Style(
		s.Padding(3), s.Gap(2), s.Wrap(true), s.Radius(12), s.BorderWidth(1), s.NoShrink(true),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	)
	if fill {
		row.Style(s.Width(s.Fill))
	}
	return row.Children(func() {
		buttons := make([]ui.Element, len(picks))
		for i, pick := range picks {
			on := pick.Value == value
			hovered := ui.NewSignal(false)
			choose := func() {
				if !on {
					onPick(pick.Value)
				}
			}
			box := ui.Box().Style(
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
				OnClick(choose).OnKey(func(ev ui.KeyEvent) bool {
				// Arrows move the choice and the focus, as in a radio group.
				step := 0
				switch ev.Key {
				case ui.KeyLeft, ui.KeyUp:
					step = -1
				case ui.KeyRight, ui.KeyDown:
					step = 1
				}
				if step == 0 || ev.Mods != 0 {
					return activate(choose)(ev)
				}
				next := (i + step + len(picks)) % len(picks)
				buttons[next].Focus()
				onPick(picks[next].Value)
				return true
			})
			buttons[i] = box
			if fill {
				box.Style(s.Grow(1), s.Basis(0))
			}
			box.Children(func() {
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
