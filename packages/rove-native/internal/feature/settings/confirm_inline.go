package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func confirmInline(app *state.App, key string, open *ui.Signal[bool], body, action func() string, danger bool, busy func() bool, onConfirm func()) {
	sz := typeScale(app)
	ui.Show(open.Get, func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 14, 12, 14)).Children(func() {
			var cancel ui.Element
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(12, 14), s.Gap(12), s.Radius(10),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Key(key).OnKey(func(k ui.KeyEvent) bool {
				if k.Key != ui.KeyEscape || k.Mods != 0 {
					return false
				}
				if !busy() {
					open.Set(false)
				}
				return true
			}).Children(func() {
				ui.Text(body).Style(
					s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
					cancel = settingButton(app, key+":cancel", tr("settings.cancel"), false, busy, func() { open.Set(false) })
					if danger {
						dangerButton(app, key+":confirm", action, busy, onConfirm)
					} else {
						settingButton(app, key+":confirm", action, true, busy, onConfirm)
					}
				})
			})
			cancel.Focus()
		})
	}, func() {})
}
