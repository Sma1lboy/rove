package settings

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/dictation"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func voiceKeyRow(app *state.App) {
	listening := ui.NewSignal(false)
	var pressed ui.KeyCode
	save := func(code ui.KeyCode) {
		next := dictation.Signal(app).Peek()
		next.Key = 0
		if code != dictation.DefaultKey {
			next.Key = uint16(code)
		}
		dictation.Set(app, next)
	}
	settingRow(app, "voice.key", tr("settings.voice.key"), tr("settings.voice.keyHint"), func() {
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			value := func() string {
				if listening.Get() {
					return i18n.T("settings.voice.keyPress")
				}
				return dictation.KeyName(dictation.KeyCode(app))
			}
			ui.Dynamic(func() {
				if !listening.Get() {
					ui.Text(value).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					if dictation.Signal(app).Get().Key != 0 {
						kit.Link(app, "voice-key-reset", tr("settings.voice.keyReset"), func() { save(dictation.DefaultKey) }, kit.Muted)
					}
					kit.Button(app, kit.ButtonProps{Key: "voice-key-set", Label: tr("settings.voice.keySet"), OnClick: func() {
						pressed = 0
						listening.Set(true)
					}})
					return
				}
				box := ui.Box().Key("voice-key-listen").Focusable().AutoFocus().Label(value)
				box.OnKey(func(k ui.KeyEvent) bool {
					if k.Code == ui.CodeEscape {
						listening.Set(false)
						return true
					}
					pressed = k.Code
					return true
				})
				box.OnKeyUp(func(ui.KeyEvent) bool {
					if pressed != 0 {
						save(pressed)
						listening.Set(false)
					}
					return true
				})
				box.OnFocus(func(focused bool) {
					if !focused {
						listening.Set(false)
					}
				})
				box.Children(func() {
					ui.Text(value).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				})
			})
		})
	})
}
