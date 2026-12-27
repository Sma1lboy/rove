package editorui

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return kit.Type(app)
}

func tr(key string) string     { return i18n.T(key) }
func trPeek(key string) string { return i18n.Peek(key) }

func errorInk(app *state.App) s.Color {
	p := app.Palette.Get()
	return p.Error.Mix(p.Ink, 0.15)
}

func inputStyle(app *state.App, sz theme.TypeScale) []s.Attr {
	return []s.Attr{
		s.Width(s.Fill), s.MinHeight(28), s.Padding(6, 10), s.Radius(8),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(s.Transparent),
		s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
		s.FocusWithin(s.BorderColor(s.Palette.Accent)),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
	}
}

func pendingRows(app *state.App, rows int, top, right, bottom, left float32) ui.Element {
	widths := [3]float32{60, 40, 50}
	return ui.Column().
		Role(ui.RoleStatus).
		Label(func() string { return tr("editor.loading") }).
		Style(s.Width(s.Fill), s.Padding(top, right, bottom, left)).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Height(26), s.Width(s.Fill), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Height(12), s.Width(s.Percent(widths[i%3])), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Hover }),
				)
			})
		}
	})
}

func placeholderLine(app *state.App, msg func() string) ui.Element {
	sz := typeScale(app)
	return ui.Text(msg).Selectable().Style(
		s.Width(s.Fill), s.Padding(12, 8), s.FontSize(sz.Meta), s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func noteLine(app *state.App, msg func() string) ui.Element {
	sz := typeScale(app)
	return ui.Text(msg).Selectable().Style(
		s.Width(s.Fill), s.Padding(4, 12), s.FontSize(sz.Meta), s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func errorRow(app *state.App, msg func() string, retry func(), key string, top, right, bottom, left float32) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(
		s.Width(s.Fill), s.Padding(top, right, bottom, left), s.Gap(8), s.Align(s.Center), s.Wrap(true),
	).Children(func() {
		ui.Text(msg).Selectable().Style(
			s.FontSize(sz.Meta), s.LineHeight(1.5), s.Grow(1), s.MinWidth(0),
			s.TextColor(func() s.Color { return errorInk(app) }),
		)
		if retry != nil {
			kit.Button(app, kit.ButtonProps{Key: key, Label: func() string { return tr("editor.retry") }, Height: 26, OnClick: retry})
		}
	})
}

func TypeScale(app *state.App) theme.TypeScale               { return typeScale(app) }
func InputStyle(app *state.App, sz theme.TypeScale) []s.Attr { return inputStyle(app, sz) }
func PendingRows(app *state.App, rows int, top, right, bottom, left float32) ui.Element {
	return pendingRows(app, rows, top, right, bottom, left)
}
func PlaceholderLine(app *state.App, msg func() string) ui.Element {
	return placeholderLine(app, msg)
}
func NoteLine(app *state.App, msg func() string) ui.Element {
	return noteLine(app, msg)
}
func ErrorRow(app *state.App, msg func() string, retry func(), key string, top, right, bottom, left float32) ui.Element {
	return errorRow(app, msg, retry, key, top, right, bottom, left)
}
func ErrorInk(app *state.App) s.Color { return errorInk(app) }
