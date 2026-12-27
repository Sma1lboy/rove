package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// PageProps is rove-web's page frame: a title with an optional note, tools on
// the right, and a scrolling body no wider than 76rem.
type PageProps struct {
	Title, Note string
	Tools       func()
	Body        func()
}

func Page(app *state.App, p PageProps) ui.Element {
	sz := Type(app)
	return ui.ScrollView().Style(
		s.Width(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(24, 24, 16, 24)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(1216), s.Gap(12)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Align(s.Start), s.Gap(16)).Children(func() {
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(8)).Children(func() {
						ui.Text(p.Title).Style(
							s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						if p.Note != "" {
							ui.Text(p.Note).Style(
								s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						}
					})
					if p.Tools != nil {
						p.Tools()
					}
				})
				p.Body()
			})
		})
	})
}
