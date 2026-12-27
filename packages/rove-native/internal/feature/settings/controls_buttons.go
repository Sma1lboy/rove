package settings

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
