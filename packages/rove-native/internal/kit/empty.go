package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

// EmptyProps is the centred placeholder of a page or panel with nothing to
// show: empty, loading, or failed (Error and Retry).
type EmptyProps struct {
	Message string
	Error   string
	Retry   func()
	Key     string // of the retry button
	Action  string // its label, when not "retry"
}

func Empty(app *state.App, p EmptyProps) ui.Element {
	sz := Type(app)
	return ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(10), s.Padding(40),
	).Children(func() {
		ui.Text(p.Message).Style(s.FontSize(sz.Body), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		if p.Error != "" {
			ui.Text(p.Error).Style(
				s.FontSize(sz.Meta), s.MaxWidth(480), s.Wrap(true), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}
		if p.Retry != nil {
			Button(app, ButtonProps{Key: p.Key, Label: func() string {
				if p.Action != "" {
					return p.Action
				}
				return i18n.T("kit.retry")
			}, OnClick: p.Retry})
		}
	})
}
