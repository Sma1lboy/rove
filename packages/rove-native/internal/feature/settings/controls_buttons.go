package settings

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func settingButton(app *state.App, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	return kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: kit.PrimaryIf(primary), Disabled: disabled, OnClick: onClick})
}

func dangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: kit.DangerQuiet, Disabled: disabled, OnClick: onClick})
}

func squareIconButton(app *state.App, key string, iconName string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(6), s.BorderWidth(1),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover), s.BorderColor(s.Palette.BorderStrong)),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		navIcon(iconName).Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func confirmDialog(app *state.App, key string, open *ui.Signal[bool], title, body, action func() string, danger bool, onConfirm func()) {
	kit.Confirm(app, kit.ConfirmProps{Key: key, Open: open, Title: title, Body: body, Action: action, Danger: danger, OnConfirm: onConfirm})
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func labelOfT(prefix string) func(string) string {
	return func(v string) string { return i18n.T(prefix + v) }
}

func dangerLinkButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	return kit.Link(app, key, label, onClick, func(p theme.Palette) s.Color { return p.Error })
}

func mutedLinkButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	return kit.Link(app, key, label, onClick, kit.Muted)
}
