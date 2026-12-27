package kit

import (
	s "github.com/egoist/mygo/style"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Input is the look of a single-line text field.
func Input(app *state.App) s.Attr {
	sz := Type(app)
	return s.Of(
		s.Height(32), s.Padding(0, 12), s.Radius(8), s.MinWidth(120),
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		s.Focused(s.BorderColor(s.Palette.Focus)),
	)
}

// Select is the look of a dropdown's closed state.
func Select(app *state.App) s.Attr {
	sz := Type(app)
	return s.Of(
		s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(sz.Meta), s.MinWidth(120), s.Gap(8),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}
