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

// Title is a dialog's heading.
func Title(app *state.App, text func() string) ui.Element {
	sz := Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

// Actions is a dialog's right-aligned button row.
func Actions(children func()) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End), s.Wrap(true)).Children(children)
}

// ConfirmProps is a confirmation before an action that changes a repo or an
// account, or deletes something. Nothing is sent until OnConfirm runs.
type ConfirmProps struct {
	Key                 string
	Open                *ui.Signal[bool]
	Title, Body, Action func() string
	Danger              bool
	OnConfirm           func()

	// DangerNow replaces Danger when the dialog's content changes while open.
	DangerNow func() bool
	// Secondary labels a second action, hidden while it returns "".
	Secondary   func() string
	OnSecondary func()

	// With Busy set the dialog stays open after OnConfirm: the caller closes it
	// when the request settles, and Error shows why it did not.
	Busy     func() bool
	Error    func() string
	OnCancel func()
}

// Confirm draws the dialog while p.Open is set. The confirm button has the
// focus and Escape cancels, as in rove-web.
func Confirm(app *state.App, p ConfirmProps) {
	sz := Type(app)
	ui.Dialog(p.Open, func(panel ui.Element) {
		panel.Role(ui.RoleAlertDialog).Label(p.Title).Style(Panel(app, 420))
		Title(app, p.Title)
		ui.Text(p.Body).Style(
			s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if p.Error != nil {
			ui.Dynamic(func() {
				if text := p.Error(); text != "" {
					ui.Text(text).Style(
						s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }),
					)
				}
			})
		}
		busy := func() bool { return p.Busy != nil && p.Busy() }
		Actions(func() {
			Button(app, ButtonProps{Key: p.Key + ":cancel", Label: func() string { return i18n.T("kit.cancel") }, Disabled: busy, OnClick: func() {
				p.Open.Set(false)
				if p.OnCancel != nil {
					p.OnCancel()
				}
			}})
			if p.Secondary != nil {
				ui.Dynamic(func() {
					if p.Secondary() == "" {
						return
					}
					Button(app, ButtonProps{Key: p.Key + ":secondary", Label: p.Secondary, Tone: DangerQuiet, Disabled: busy, OnClick: p.OnSecondary})
				})
			}
			confirm := func(danger bool) {
				tone := Primary
				if danger {
					tone = Danger
				}
				Button(app, ButtonProps{Key: p.Key + ":confirm", Label: p.Action, Tone: tone, Disabled: busy, OnClick: func() {
					if p.Busy == nil {
						p.Open.Set(false)
					}
					p.OnConfirm()
				}}).Focus()
			}
			if p.DangerNow == nil {
				confirm(p.Danger)
			} else {
				ui.Dynamic(func() { confirm(p.DangerNow()) })
			}
		})
	})
}
