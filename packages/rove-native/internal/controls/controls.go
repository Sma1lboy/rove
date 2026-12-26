package controls

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	i18n.Register("controls", map[string]string{"controls.cancel": "取消"}, map[string]string{"controls.cancel": "Cancel"})
}

type MenuAction struct {
	Label    string
	Danger   bool
	Disabled bool
	Run      func()
}

func TypeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func MoreMenu(app *state.App, key string, label func() string, items func() []MenuAction) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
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
}

func ButtonStyle(app *state.App, kind string, disabled func() bool) s.Attr {
	sz := TypeScale(app)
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

func ActionButton(app *state.App, key string, label func() string, kind string, disabled func() bool, onClick func()) ui.Element {
	el := ui.Button(label).Key(key).Label(label).OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	el.Style(ButtonStyle(app, kind, disabled))
	return el
}

func PrimaryButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return ActionButton(app, key, label, "primary", disabled, onClick)
}

func SecondaryButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return ActionButton(app, key, label, "default", disabled, onClick)
}

func DangerButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return ActionButton(app, key, label, "danger", disabled, onClick)
}

func DialogPanelStyle(app *state.App, width float32) s.Attr {
	return s.Of(
		s.Width(width), s.MaxWidth(s.Percent(94)), s.Padding(20), s.Gap(14), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func DialogTitle(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(TypeScale(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func DialogActions(app *state.App, children func()) ui.Element {
	return ui.Row().Style(
		s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End), s.Wrap(true),
	).Children(children)
}

func DialogBody(app *state.App, text string) ui.Element {
	sz := TypeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func ConfirmDialog(app *state.App, open *ui.Signal[bool], title, body, action func() string, busy func() bool, errText func() string, onConfirm, onCancel func()) {
	if open == nil {
		return
	}
	ui.Dialog(open, func(panel ui.Element) {
		panel.Label(title).Style(DialogPanelStyle(app, 440))
		ui.Dynamic(func() {
			DialogTitle(app, title())
			DialogBody(app, body())
			if errText != nil {
				if text := errText(); text != "" {
					ui.Text(text).Style(
						s.FontSize(TypeScale(app).Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }),
					)
				}
			}
			DialogActions(app, func() {
				var off func() bool
				if busy != nil {
					off = func() bool { return busy() }
				}
				SecondaryButton(app, "dialog-cancel", func() string { return i18n.T("controls.cancel") }, off, func() {
					if onCancel != nil {
						onCancel()
					}
				})
				PrimaryButton(app, "dialog-confirm", action, off, func() {
					if onConfirm != nil {
						onConfirm()
					}
				})
			})
		})
	})
}

func SelectStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(30), s.Padding(0, 10), s.Radius(8), s.FontSize(TypeScale(app).Body), s.MinWidth(120),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
	)
}

func TextInputStyle(app *state.App) s.Attr {
	sz := TypeScale(app)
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
