package settings

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func settingButton(app *state.App, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	sz := typeScale(app)
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	off := func() bool { return disabled != nil && disabled() }
	st := s.Of(
		s.Height(28), s.Padding(0, 10), s.Radius(8), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.BorderWidth(1), s.NoShrink(true),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if off() || !primary {
				return p.Inset
			}
			return p.Accent
		}),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if off() {
				return p.Muted
			}
			if primary {
				return p.Paper
			}
			return p.Ink
		}),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if primary && !off() {
				return p.Accent
			}
			return p.Line
		}),
		s.Disabled(s.Opacity(0.5)),
	)
	if primary {
		st = s.Of(st, s.Hover(s.Background(s.Palette.AccentHover)))
	} else {
		st = s.Of(st, s.Hover(s.Background(s.Palette.SurfaceHover)))
	}
	el.Style(st)
	return el
}

func dangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	sz := typeScale(app)
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	el.Style(
		s.Height(28), s.Padding(0, 10), s.Radius(8), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.BorderWidth(1), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if disabled != nil && disabled() {
				return p.Muted
			}
			return p.Error
		}),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
		s.Disabled(s.Opacity(0.5)),
	)
	return el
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

func smallIconButton(app *state.App, key string, iconName string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(24), s.Height(24), s.Radius(6),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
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
	sz := typeScale(app)
	ui.Dialog(open, func(panel ui.Element) {
		panel.Style(
			s.Width(420), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Text(func() string { return title() }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return body() }).Style(
			s.FontSize(sz.Body), s.Wrap(true), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			settingButton(app, key+":cancel", tr("settings.cancel"), false, nil, func() { open.Set(false) })
			if danger {
				dangerButton(app, key+":confirm", action, nil, func() {
					open.Set(false)
					onConfirm()
				})
			} else {
				settingButton(app, key+":confirm", action, true, nil, func() {
					open.Set(false)
					onConfirm()
				})
			}
		})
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
