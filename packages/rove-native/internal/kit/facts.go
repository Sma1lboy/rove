package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

// Facts is rove-web's term and value list; call Fact once per row inside it.
func Facts(children func()) ui.Element {
	return ui.Box().Style(
		s.Width(s.Fill), s.Columns(s.Tracks(s.FitContent(), s.Fr(1))),
		s.GapX(20), s.GapY(8), s.Align(s.Center), s.Padding(0, 0, 0, 40),
	).Children(children)
}

// Fact is one row of Facts: a subtle term and a wrapping value.
func Fact(app *state.App, term string, value func()) {
	ui.Text(term).Style(s.FontSize(Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	ui.Row().Style(s.Wrap(true), s.GapX(8), s.GapY(4), s.Align(s.Center), s.MinWidth(0)).Children(value)
}
