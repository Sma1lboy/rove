package artifacts

import (
	"errors"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func monoPx(app *state.App) float32 {
	return float32(theme.Type(func() float64 { return app.Prefs.Get().UIFontSize }).Mono()) * 0.6
}

func errorInk(app *state.App) s.Color {
	p := app.Palette.Get()
	return p.Error.Mix(p.Ink, 0.15)
}

func buttonStyle(app *state.App, height float32) []s.Attr {
	sz := typeScale(app)
	return []s.Attr{
		s.Height(height), s.Padding(0, 10), s.Radius(8), s.NoShrink(true),
		s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.2),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Cursor(s.CursorPointer),
		s.Hover(
			s.Background(s.Palette.SurfacePressed),
			s.BorderColor(s.Palette.BorderStrong),
		),
		s.Disabled(s.Cursor(s.CursorDefault), s.Opacity(0.5)),
	}
}

func linkButtonStyle(app *state.App, sz theme.TypeScale) []s.Attr {
	return []s.Attr{
		s.FontSize(sz.Meta), s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.Padding(0, 4), s.Height(22),
		s.Background(s.Transparent), s.BorderWidth(0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		s.Hover(s.TextColor(s.Palette.Text)),
	}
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

func iconButton(app *state.App, name, labelKey, key string, onclick func()) ui.Element {
	hovered := ui.NewSignal(false)
	label := func() string { return tr(labelKey) }
	btn := ui.ButtonBase().Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).
		OnHover(hovered.Set).
		Style(
			s.Width(28), s.Height(28), s.Radius(8), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		)
	if onclick != nil {
		btn.OnClick(onclick)
	}
	btn.Children(func() {
		icons.Icon(name).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Muted
		}))
	})
	return btn
}

func pendingRows(app *state.App, rows int, top, right, bottom, left float32) ui.Element {
	widths := [3]float32{60, 40, 50}
	return ui.Column().
		Role(ui.RoleStatus).
		Label(func() string { return tr("artifact.loading") }).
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
			ui.Button(func() string { return tr("artifact.retry") }).Key(key).
				OnClick(retry).Style(buttonStyle(app, 26)...)
		}
	})
}

func searchField(app *state.App, sig *ui.Signal[string], key, labelKey string, onEnter func(shift bool) bool) {
	sz := typeScale(app)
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
			Style(inputStyle(app, sz)...)
		el.Style(s.Padding(4, 30, 4, 30), s.Height(28))
		ui.Box().Style(s.Position(s.Absolute), s.Left(10), s.Top(0), s.Bottom(0), s.Justify(s.Center)).Children(func() {
			icons.Icon("search").Style(s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.Show(func() bool { return sig.Get() != "" }, func() {
			ui.Box().Style(s.Position(s.Absolute), s.Right(4), s.Top(0), s.Bottom(0), s.Justify(s.Center)).Children(func() {
				iconButton(app, "close", "dataView.clearSearch", key+"-clear", func() { sig.Set("") }).
					Style(s.Width(20), s.Height(20))
			})
		}, func() {})
	})
}

func errorDetail(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}
