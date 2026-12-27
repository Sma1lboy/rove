package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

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

func cardHead(app *state.App, iconName string, title, subtitle string, extra ...func()) ui.Element {
	return cardHeadBadge(app, iconName, title, "", subtitle, extra...)
}

func cardHeadBadge(app *state.App, iconName string, title, badge, subtitle string, extra ...func()) ui.Element {
	sz := kit.Type(app)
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
			ui.Row().Style(s.Gap(8), s.Align(s.Baseline), s.MinWidth(0)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if badge != "" {
					ui.Text(badge).Style(
						s.FontSize(sz.Meta), s.SingleLine(true), s.MaxWidth(s.Percent(50)),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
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

func divider(app *state.App) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Padding(0, 2)).Children(func() {
		ui.Box().Style(
			s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
		)
	})
}

func inlineBox(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(16), s.Gap(12), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func confirmBlock(app *state.App, key, body, action string, busy bool, onConfirm, onCancel func()) ui.Element {
	sz := kit.Type(app)
	return ui.Column().Style(inlineBox(app)).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Key != ui.KeyEscape || busy {
			return false
		}
		onCancel()
		return true
	}).Children(func() {
		ui.Text(body).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		kit.Actions(func() {
			disabled := func() bool { return busy }
			kit.Button(app, kit.ButtonProps{Key: key + ":cancel", Label: func() string { return i18n.T("connectors.cancel") }, Height: 32, Disabled: disabled, OnClick: onCancel}).AutoFocus()
			kit.Button(app, kit.ButtonProps{Key: key + ":confirm", Label: func() string { return action }, Tone: kit.Danger, Height: 32, Disabled: disabled, OnClick: onConfirm})
		})
	})
}

// copyButton swaps its label for "copied" for a moment, as rove-web does.
// idle is the icon before the label the rest of the time, "" for none.
func copyButton(m *model, key, idle string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return kit.Button(m.app, kit.ButtonProps{Key: key, Disabled: disabled, OnClick: onClick,
		IconName: func() string {
			if m.Copied.Get() == key {
				return "check"
			}
			return idle
		},
		Label: func() string {
			if m.Copied.Get() == key {
				return i18n.T("connectors.copied")
			}
			return label()
		},
	})
}

func openURLButton(app *state.App, key string, label func() string, url string) ui.Element {
	return kit.Button(app, kit.ButtonProps{Key: key, Label: label, OnClick: func() {
		if c := ui.Current(); c != nil && url != "" {
			c.OpenURL(url)
		}
	}})
}

func markIcon(app *state.App, name string, size float32) ui.Element {
	return icons.Icon(name).Style(
		s.Width(size), s.Height(size), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func choiceButton(app *state.App, key, label string, active, disabled bool, onClick func(), icon ...func()) ui.Element {
	sz := kit.Type(app)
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
		if len(icon) > 0 {
			icon[0]()
			return
		}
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
	if len(icon) > 0 {
		el.Tooltip(label)
	}
	return el
}

func pending(app *state.App, failed, retryKey string, retry func()) {
	if failed == "" {
		kit.Note(app, i18n.T("connectors.loading"))
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
		kit.ErrorLine(app, fill("connectors.loadFailed", "error", failed))
		kit.Button(app, kit.ButtonProps{Key: retryKey, Label: func() string { return i18n.T("connectors.retry") }, OnClick: retry})
	})
}
