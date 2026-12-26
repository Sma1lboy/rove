package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func cardStyle(app *state.App, flash bool) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(16), s.Gap(12), s.Radius(12),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if flash {
				return p.AccentSoft
			}
			return p.Surface
		}),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if flash {
				return p.Accent
			}
			return p.Line
		}),
	)
}

func card(app *state.App, flash bool, children func()) ui.Element {
	return ui.Column().Style(cardStyle(app, flash)).Children(children)
}

type menuAction struct {
	Label    string
	Danger   bool
	Disabled bool
	Run      func()
}

func moreMenu(app *state.App, key string, label func() string, items func() []menuAction) ui.Element {
	hovered := ui.NewSignal(false)
	el := ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).PopoverMenuButton(func(mu *ui.Menu) {
		for _, item := range items() {
			mi := mu.Item(item.Label)
			if item.Danger {
				mi.Danger()
			}
			if item.Disabled {
				mi.Disabled(true)
			}
			if item.Run != nil {
				mi.OnClick(item.Run)
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		icons.Icon("dots").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
	return el
}

func cardHead(app *state.App, iconName string, title, subtitle string, extra ...func()) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
		ui.Box().Style(
			s.Width(36), s.Height(36), s.Radius(9), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			icons.Icon(iconName).Style(
				s.Width(20), s.Height(20),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if subtitle != "" {
				ui.Text(subtitle).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		for _, more := range extra {
			more()
		}
	})
}

func bodyText(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func noteText(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func subtleText(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func monoText(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight),
		s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func errorLine(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Error }),
	)
}

func warningLine(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
	)
}

func successLine(app *state.App, text string) ui.Element {
	sz := typeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Success }),
	)
}

func buttonStyle(app *state.App, kind string, disabled func() bool) s.Attr {
	sz := typeScale(app)
	off := func() bool { return disabled != nil && disabled() }
	base := s.Of(
		s.Height(30), s.Padding(0, 12), s.Radius(8),
		s.FontSize(sz.Body), s.FontWeight(s.Medium), s.NoShrink(true), s.LineHeight(theme.BodyLineHeight),
		s.BorderWidth(1),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if off() {
				return p.Inset
			}
			switch kind {
			case "primary":
				return p.Accent
			case "danger":
				return p.Surface
			default:
				return p.Inset
			}
		}),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if off() {
				return p.Muted
			}
			switch kind {
			case "primary":
				return p.Paper
			case "danger":
				return p.Error
			default:
				return p.Ink
			}
		}),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if kind == "primary" && !off() {
				return p.Accent
			}
			return p.Line
		}),
		s.Disabled(s.Opacity(0.5)),
	)
	if kind == "primary" {
		return s.Of(base, s.Hover(s.Background(s.Palette.AccentHover)))
	}
	return s.Of(base, s.Hover(s.Background(s.Palette.SurfaceHover)))
}

func actionButton(app *state.App, key string, label func() string, kind string, disabled func() bool, onClick func()) ui.Element {
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	el.Style(buttonStyle(app, kind, disabled))
	return el
}

func primaryButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return actionButton(app, key, label, "primary", disabled, onClick)
}

func secondaryButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return actionButton(app, key, label, "default", disabled, onClick)
}

func dangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return actionButton(app, key, label, "danger", disabled, onClick)
}

func linkButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	sz := typeScale(app)
	el.Style(s.Of(
		s.Height(24), s.Padding(0, 2), s.NoShrink(true), s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.Background(s.Transparent), s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if disabled != nil && disabled() {
				return p.Subtle
			}
			return p.Accent
		}),
		s.Disabled(s.Opacity(0.45)),
	))
	return el
}

func iconButton(app *state.App, key string, iconName string, label func() string, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	off := func() bool { return disabled != nil && disabled() }
	el := ui.Box().Style(
		s.Width(30), s.Height(30), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() && !off() {
				return p.Hover
			}
			return p.Inset
		}),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Opacity(func() float32 {
			if off() {
				return 0.45
			}
			return 1
		}),
	).OnHover(hovered.Set).OnClick(func() {
		if !off() {
			onClick()
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				if hovered.Get() && !off() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
	if disabled != nil {
		el.Disabled(disabled)
	}
	return el
}

func selectStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(30), s.Padding(0, 10), s.Radius(8), s.FontSize(typeScale(app).Body), s.MinWidth(120),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func dialogPanelStyle(app *state.App, width float32) s.Attr {
	return s.Of(
		s.Width(width), s.MaxWidth(s.Percent(94)), s.Padding(20), s.Gap(14), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func textInputStyle(app *state.App) s.Attr {
	sz := typeScale(app)
	return s.Of(
		s.Height(32), s.Padding(0, 10), s.Radius(8), s.MinWidth(120),
		s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		s.Focused(s.BorderColor(s.Palette.Focus)),
	)
}

func divider(app *state.App) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Padding(0, 2)).Children(func() {
		ui.Box().Style(
			s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
		)
	})
}

func confirmBlock(app *state.App, key, body, action string, busy bool, onConfirm, onCancel func()) ui.Element {
	sz := typeScale(app)
	return ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Text(body).Style(
			s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			disabled := func() bool { return busy }
			dangerButton(app, key+":confirm", func() string { return action }, disabled, onConfirm)
			secondaryButton(app, key+":cancel", func() string { return i18n.T("connectors.cancel") }, disabled, onCancel)
		})
	})
}

func keyValue(app *state.App, label, value string, valueWarn bool) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
		ui.Text(label).Style(
			s.Width(132), s.NoShrink(true), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(value).Style(
			s.Grow(1), s.MinWidth(0), s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if valueWarn {
					return p.Warning
				}
				return p.Ink
			}),
		)
	})
}

func copyButton(m *model, key, label, text string) ui.Element {
	return secondaryButton(m.app, key, func() string { return label }, nil, func() {
		m.copyText(text)
	})
}

func openURLButton(app *state.App, key string, label func() string, url string) ui.Element {
	return secondaryButton(app, key, label, nil, func() {
		if c := ui.Current(); c != nil && url != "" {
			c.OpenURL(url)
		}
	})
}

func markIcon(app *state.App, name string, size float32) ui.Element {
	return icons.Icon(name).Style(
		s.Width(size), s.Height(size), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func choiceButton(app *state.App, key, label string, active, disabled bool, onClick func()) ui.Element {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	el := ui.Box().Style(
		s.Height(28), s.Padding(0, 10), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() && !disabled {
				return p.Hover
			}
			return p.Inset
		}),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.Line
		}),
		s.Opacity(func() float32 {
			if disabled {
				return 0.45
			}
			return 1
		}),
	).OnHover(hovered.Set).OnClick(func() {
		if !disabled {
			onClick()
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
	if disabled {
		el.Disabled(func() bool { return true })
	}
	return el
}

func statePill(app *state.App, text string, tone string) ui.Element {
	sz := typeScale(app)
	return ui.Box().Style(
		s.Padding(3, 8), s.Radius(999), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(text).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.1), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch tone {
				case "success":
					return p.Success
				case "warning":
					return p.Warning
				case "error":
					return p.Error
				default:
					return p.Muted
				}
			}),
		)
	})
}
