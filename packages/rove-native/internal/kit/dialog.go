package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Panel is the look of a dialog panel of the given width.
func Panel(app *state.App, width float32) s.Attr {
	return s.Of(
		s.Width(width), s.MaxWidth(s.Percent(94)), s.Padding(20), s.Gap(14), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

// ConfirmProps is a confirmation before an action that changes a repo or an
// account, or deletes something. Nothing is sent until OnConfirm runs.
type ConfirmProps struct {
	Key                 string
	Open                *ui.Signal[bool]
	Title, Body, Action func() string
	Danger              bool
	OnConfirm           func()
}

// Confirm draws the dialog while p.Open is set. The confirm button has the
// focus and Escape cancels, as in rove-web.
func Confirm(app *state.App, p ConfirmProps) {
	sz := Type(app)
	ui.Dialog(p.Open, func(panel ui.Element) {
		panel.Role(ui.RoleAlertDialog).Label(p.Title).Style(Panel(app, 420))
		ui.Text(p.Title).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(p.Body).Style(
			s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			Button(app, ButtonProps{Key: p.Key + ":cancel", Label: func() string { return i18n.T("kit.cancel") }, OnClick: func() { p.Open.Set(false) }})
			tone := Primary
			if p.Danger {
				tone = Danger
			}
			Button(app, ButtonProps{Key: p.Key + ":confirm", Label: p.Action, Tone: tone, OnClick: func() {
				p.Open.Set(false)
				p.OnConfirm()
			}}).Focus()
		})
	})
}
