package listparts

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func SearchField(app *state.App, sig *ui.Signal[string], key string, label, placeholder, clearLabel func() string, onFocus func(bool), onEscapeEmpty func() bool) ui.Element {
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	el := ui.TextInput(sig).
		Placeholder(placeholder).
		OnTextKey(func(k ui.TextKey) bool {
			if k.Key == ui.KeyEscape && k.Mods == 0 {
				if sig.Peek() != "" {
					sig.Set("")
					return true
				}
				if onEscapeEmpty != nil && onEscapeEmpty() {
					return true
				}
			}
			return false
		}).
		Key(key).
		Label(label).
		Style(
			s.Width(s.Fill), s.Height(32), s.Padding(4, 28, 4, 32), s.Radius(8),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(s.Transparent),
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
			s.FocusWithin(s.BorderColor(s.Palette.Accent)),
			s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		)
	el.Children(func() {
		ui.Box().Style(
			s.Position(s.Absolute), s.Left(12), s.Top(0), s.Bottom(0), s.Width(16),
			s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
		).Children(func() {
			icons.Icon("search").Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.Show(func() bool { return sig.Get() != "" }, func() {
			hovered := ui.NewSignal(false)
			ui.Box().Style(
				s.Position(s.Absolute), s.Right(8), s.Top(0), s.Bottom(0), s.Width(20),
				s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			).OnHover(hovered.Set).
				Role(ui.RoleButton).
				Label(clearLabel).
				OnClick(func() { sig.Set("") }).
				Children(func() {
					icons.Icon("close").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}))
				})
		})
	})
	if onFocus != nil {
		el.OnFocus(onFocus)
	}
	return el
}
