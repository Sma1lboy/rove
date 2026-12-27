package artifacts

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func monoPx(app *state.App) float32 { return float32(kit.Type(app).Mono()) * 0.6 }

func searchField(app *state.App, sig *ui.Signal[string], key, labelKey string, onEnter func(shift bool) bool) {
	sz := kit.Type(app)
	ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Align(s.Center)).Children(func() {
		el := ui.TextInput(sig).
			Placeholder(func() string { return tr(labelKey) }).
			OnTextKey(func(k ui.TextKey) bool {
				if k.Key == ui.KeyEnter && onEnter != nil {
					return onEnter(k.Mods&ui.Shift != 0)
				}
				if k.Key == ui.KeyEscape && sig.Peek() != "" {
					sig.Set("")
					return true
				}
				return false
			}).
			Label(func() string { return tr(labelKey) }).
			Key(key).
			Style(editorui.InputStyle(app, sz)...)
		el.Style(s.Padding(4, 30, 4, 30), s.Height(28))
		ui.Box().Style(s.Position(s.Absolute), s.Left(10), s.Top(0), s.Bottom(0), s.Justify(s.Center)).Children(func() {
			icons.Icon("search").Style(s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.Show(func() bool { return sig.Get() != "" }, func() {
			ui.Box().Style(s.Position(s.Absolute), s.Right(4), s.Top(0), s.Bottom(0), s.Justify(s.Center)).Children(func() {
				kit.IconButton(app, kit.IconButtonProps{
					Key: key + "-clear", Icon: "close", Size: 20, IconSize: 14,
					Label:   func() string { return tr("dataView.clearSearch") },
					OnClick: func() { sig.Set("") },
				})
			})
		}, func() {})
	})
}
