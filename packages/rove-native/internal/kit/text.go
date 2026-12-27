package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"unicode"
	"unicode/utf8"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func para(app *state.App, text string, size func() float32, color func(theme.Palette) s.Color) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(size), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

// Body, Note and Fine are wrapping paragraphs, from ink to faint.
func Body(app *state.App, text string) ui.Element { return para(app, text, Type(app).Body, Ink) }
func Note(app *state.App, text string) ui.Element { return para(app, text, Type(app).Meta, Muted) }
func Fine(app *state.App, text string) ui.Element {
	return para(app, text, Type(app).Meta, func(p theme.Palette) s.Color { return p.Subtle })
}

// ErrorLine, WarningLine and SuccessLine are status paragraphs.
func ErrorLine(app *state.App, text string) ui.Element {
	return para(app, text, Type(app).Meta, func(p theme.Palette) s.Color { return p.Error })
}

func WarningLine(app *state.App, text string) ui.Element {
	return para(app, text, Type(app).Meta, func(p theme.Palette) s.Color { return p.Warning })
}

func SuccessLine(app *state.App, text string) ui.Element {
	return para(app, text, Type(app).Meta, func(p theme.Palette) s.Color { return p.Success })
}

// Code is wrapping monospace text.
func Code(app *state.App, text string) ui.Element {
	return para(app, text, Type(app).Mono, Ink).Style(s.Font(theme.MonoFont))
}

// Pill is a small rounded status label; tone is "success", "warning", "error"
// or "" for muted.
func Pill(app *state.App, text, tone string) ui.Element {
	sz := Type(app)
	return ui.Box().Style(
		s.Padding(3, 8), s.Radius(999), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(text).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.1), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch tone {
				case "success":
					return p.Success
				case "warning":
					return p.Warning
				case "error":
					return p.Error
				}
				return p.Muted
			}),
		)
	})
}

// Capitalize upper-cases the first letter.
func Capitalize(v string) string {
	if v == "" {
		return v
	}
	r, n := utf8.DecodeRuneInString(v)
	return string(unicode.ToUpper(r)) + v[n:]
}
