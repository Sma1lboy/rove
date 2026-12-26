package continuechat

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type size func(theme.TypeScale) func() float32

type tone func(*state.App) s.Color

var (
	meta  size = func(t theme.TypeScale) func() float32 { return t.Meta }
	body  size = func(t theme.TypeScale) func() float32 { return t.Body }
	title size = func(t theme.TypeScale) func() float32 { return t.Title }

	ink    tone = func(app *state.App) s.Color { return app.Palette.Get().Ink }
	muted  tone = func(app *state.App) s.Color { return app.Palette.Get().Muted }
	subtle tone = func(app *state.App) s.Color { return app.Palette.Get().Subtle }
)

func fontSize(app *state.App, pick size) func() float32 {
	return pick(theme.Type(func() float64 { return app.Prefs.Get().UIFontSize }))
}

func text(app *state.App, value string, pick size, color tone) ui.Element {
	return ui.Text(value).Style(
		s.FontSize(fontSize(app, pick)), s.LineHeight(theme.BodyLineHeight),
		s.TextColor(func() s.Color { return color(app) }),
	)
}

func Dialogs(app *state.App) {
	d := stateFor(app)
	d.ctx = ui.Current()
	ui.Dialog(d.open, func(panel ui.Element) {
		mode := d.mode.Get()
		taskID := d.taskID.Get()
		task, _ := taskByID(app, taskID)
		heading := i18n.T("continuechat.forkTitle")
		if mode == modeRunAgain {
			heading = i18n.T("continuechat.runAgainTitle")
		}
		submit := func() {
			if mode == modeRunAgain {
				d.submitRunAgain(app, task)
			} else {
				d.submitFork(app, task)
			}
		}
		panel.Key("continuechat-dialog").Label(heading).Style(
			s.Width(560), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { d.close() })
		panel.OverlayShortcut(ui.Cmd, ui.KeyE, func() { d.cycleEngine() })
		panel.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
				text(app, heading, title, ink).Style(s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true))
				closeButton(app, func() { d.close() })
			})
			actionRow(app, d, task, mode)
			if mode == modeRunAgain {
				text(app, i18n.T("continuechat.runAgainHint"), meta, muted)
				runAgainPrompt(app, d)
			} else {
				text(app, i18n.T("continuechat.forkHint"), meta, muted)
				promptCard(app, d, submit)
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				enginePicker(app, d)
				if mode == modeFork {
					forkControls(app, d, task)
				}
			})
			ui.Show(func() bool { return d.err.Get() != "" }, func() {
				ui.Text(func() string { return d.err.Get() }).Key("continuechat-error").Style(
					s.FontSize(fontSize(app, meta)), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			actions(app, d, mode, submit)
		})
	})
}

func actionRow(app *state.App, d *dialogState, task bridge.TaskRow, mode dialogMode) {
	source := task.Name()
	if source == "" {
		source = d.taskID.Peek()
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Box().Style(
			s.Padding(3, 10), s.Radius(8), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
		).Children(func() {
			text(app, i18n.T("continuechat.ownFolder"), meta, func(app *state.App) s.Color { return app.Palette.Get().Accent }).
				Style(s.FontWeight(s.Medium))
		})
		text(app, source, meta, muted).Style(s.SingleLine(true), s.MinWidth(0),
			s.Shrink(1)).Tooltip(fmt.Sprintf(i18n.T("continuechat.fromSession"), source))
		icons.Icon("arrow-right").Style(s.Width(14), s.Height(14), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		ui.Text(func() string {
			if base := d.base.Get(); base != "" {
				return base
			}
			if mode == modeRunAgain {
				return i18n.T("continuechat.ownFolder")
			}
			return defaultBase(task)
		}).Style(
			s.FontSize(fontSize(app, meta)), s.FontWeight(s.Medium), s.SingleLine(true), s.MaxWidth(s.Percent(50)),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func cardStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(10, 12), s.Radius(12),
		s.Background(func() s.Color { p := app.Palette.Get(); return p.Paper.Mix(p.Surface, 0.65) }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func promptCard(app *state.App, d *dialogState, submit func()) {
	ui.Column().Style(cardStyle(app), s.FocusWithin(s.BorderColor(s.Palette.Accent))).Children(func() {
		ta := ui.TextAreaBase(d.prompt)
		ta.Lines(3, 10).
			Placeholder(func() string { return i18n.T("continuechat.forkPrompt") }).
			OnTextKey(func(k ui.TextKey) bool {
				if !ta.Composing() && k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
					submit()
					return true
				}
				return false
			}).
			OnChange(func() {
				if d.err.Peek() != "" && !d.uncertain.Peek() {
					d.err.Set("")
				}
			}).
			Disabled(func() bool { return d.busy.Get() }).
			Style(
				s.Width(s.Fill), s.Padding(0),
				s.FontSize(fontSize(app, meta)), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
				s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
			).
			Key("continuechat-prompt").
			Label(func() string { return i18n.T("continuechat.forkPrompt") }).
			Focus()
	})
}

func runAgainPrompt(app *state.App, d *dialogState) {
	ui.ScrollView().Style(cardStyle(app), s.Height(140)).Children(func() {
		ui.Text(func() string {
			if brief := d.brief.Get(); brief != nil {
				return brief.Prompt
			}
			if d.loading.Get() {
				return i18n.T("continuechat.runAgainLoading")
			}
			return ""
		}).Key("continuechat-prompt-text").Selectable().Style(
			s.FontSize(fontSize(app, meta)), s.LineHeight(1.5), s.Wrap(true),
			s.TextColor(func() s.Color {
				if d.brief.Get() == nil {
					return app.Palette.Get().Muted
				}
				return app.Palette.Get().Ink
			}),
		)
	})
}

func forkControls(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Row().Style(s.Grow(1), s.MinWidth(200), s.Gap(8), s.Align(s.Center)).Children(func() {
		text(app, i18n.T("continuechat.forkBase"), meta, muted)
		ui.TextInput(d.base).Key("continuechat-base").
			Label(func() string { return i18n.T("continuechat.forkBase") }).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(32), s.Padding(0, 10), s.Radius(8),
				s.FontSize(fontSize(app, meta)),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
	})
	if task.WorkspaceOn != "" {
		return
	}
	ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
		text(app, i18n.T("continuechat.forkAttempts"), meta, muted)
		for n := 1; n <= 5; n++ {
			selected := func() bool { return d.attempts.Get() == n }
			ui.Button(fmt.Sprint(n)).
				Key(fmt.Sprintf("continuechat-attempt:%d", n)).
				Label(fmt.Sprintf("%s %d", i18n.T("continuechat.forkAttempts"), n)).
				OnClick(func() { d.attempts.Set(n) }).
				Style(
					s.Width(28), s.Height(28), s.Padding(0), s.Radius(8),
					s.FontSize(fontSize(app, meta)), s.FontWeight(s.Medium), s.BorderWidth(0),
					s.Background(func() s.Color {
						if selected() {
							return app.Palette.Get().AccentSoft
						}
						return s.Transparent
					}),
					s.TextColor(func() s.Color {
						if selected() {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Muted
					}),
				)
		}
	})
}

func actions(app *state.App, d *dialogState, mode dialogMode, submit func()) {
	label := func() string {
		if mode == modeRunAgain {
			return i18n.T("continuechat.runAgainSend")
		}
		return i18n.T("continuechat.forkSend")
	}
	disabled := func() bool {
		if d.busy.Get() || d.loading.Get() || d.uncertain.Get() {
			return true
		}
		if mode == modeRunAgain {
			b := d.brief.Get()
			return b == nil || strings.TrimSpace(b.Prompt) == ""
		}
		return strings.TrimSpace(d.prompt.Get()) == ""
	}
	button := s.Of(s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(fontSize(app, meta)), s.FontWeight(s.Medium))
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
		ui.Show(func() bool { return d.busy.Get() }, func() {
			ui.Spinner().Style(s.Width(14), s.Height(14))
		}, func() {})
		ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("continuechat-cancel").
			OnClick(func() { d.close() }).
			Disabled(func() bool { return d.busy.Get() }).
			Style(button,
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			)
		ui.Button(label).Key("continuechat-submit").
			Disabled(disabled).
			OnClick(submit).
			Style(button,
				s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
				s.Background(func() s.Color { return app.Palette.Get().Accent }),
			)
	})
}

func closeButton(app *state.App, onClick func()) {
	ui.Box().Key("continuechat-close").
		Focusable().Role(ui.RoleButton).OnClick(onClick).
		Label(func() string { return i18n.T("continuechat.close") }).
		Tooltip(func() string { return i18n.T("continuechat.close") }).
		Style(
			s.Width(28), s.Height(28), s.Radius(999),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).Children(func() {
		icons.Icon("close").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
