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
)

func Dialogs(app *state.App) {
	d := stateFor(app)
	d.ctx = ui.Current()
	ui.Watch(d.open.Get, func(open, was bool) {
		if was && !open {
			d.keepDraft()
		}
	})
	ui.Dialog(d.open, func(panel ui.Element) {
		mode := d.mode.Get()
		taskID := d.taskID.Get()
		task, _ := taskByID(app, taskID)
		title := i18n.T("continuechat.forkTitle")
		if mode == modeRunAgain {
			title = i18n.T("continuechat.runAgainTitle")
		}
		panel.Key("continuechat-dialog").Label(title).Style(
			s.Width(560), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { d.close() })
		panel.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				closeButton(app, func() { d.close() })
			})
			source := task.Name()
			if source == "" {
				source = taskID
			}
			if mode == modeRunAgain {
				ui.Text(fmt.Sprintf(i18n.T("continuechat.runAgainSource"), source)).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(i18n.T("continuechat.runAgainHint")).Style(
					s.FontSize(12), s.LineHeight(1.4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				runAgainBody(app, d, task)
			} else {
				ui.Text(fmt.Sprintf(i18n.T("continuechat.forkSource"), source)).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(i18n.T("continuechat.forkHint")).Style(
					s.FontSize(12), s.LineHeight(1.4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				forkBody(app, d, task)
			}
			ui.Show(func() bool { return d.err.Get() != "" }, func() {
				ui.Text(func() string { return d.err.Get() }).Key("continuechat-error").Style(
					s.FontSize(12), s.LineHeight(1.4), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("continuechat-cancel").
					Tooltip(func() string { return i18n.T("continuechat.cancel") }).
					OnClick(func() { d.close() }).
					Style(
						s.Height(30), s.Padding(0, 12), s.Radius(8),
						s.FontSize(13), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					)
				submitLabel := i18n.T("continuechat.forkSend")
				if mode == modeRunAgain {
					submitLabel = i18n.T("continuechat.runAgainSend")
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
				ui.Button(func() string {
					if d.busy.Get() {
						return i18n.T("continuechat.sending")
					}
					return submitLabel
				}).Key("continuechat-submit").Label(func() string { return submitLabel }).Tooltip(func() string { return submitLabel }).
					Disabled(disabled).
					OnClick(func() {
						if mode == modeRunAgain {
							d.submitRunAgain(app, task)
						} else {
							d.submitFork(app, task)
						}
					}).
					Style(
						s.Height(30), s.Padding(0, 14), s.Radius(8),
						s.FontSize(13), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
						s.Background(func() s.Color { return app.Palette.Get().Accent }),
					)
			})
		})
	})
}

func closeButton(app *state.App, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).
		Key("continuechat-close").Role(ui.RoleButton).Label(func() string { return i18n.T("continuechat.close") }).
		Tooltip(func() string { return i18n.T("continuechat.close") }).Children(func() {
		icons.Icon("close").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func forkBody(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
			ui.Text(i18n.T("continuechat.forkBase")).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.TextInput(d.base).Key("continuechat-base").
				Placeholder(func() string { return "main" }).
				Label(func() string { return i18n.T("continuechat.forkBase") }).
				Style(
					s.Width(s.Fill), s.Height(32), s.Padding(0, 10), s.Radius(8),
					s.FontSize(13),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
		})
		if task.WorkspaceOn != "" {
			return
		}
		ui.Column().Style(s.Gap(4)).Children(func() {
			ui.Text(i18n.T("continuechat.forkAttempts")).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				for i := 1; i <= 5; i++ {
					n := i
					ui.Button(fmt.Sprintf("%d", n)).
						Key(fmt.Sprintf("continuechat-attempt:%d", n)).
						Label(fmt.Sprintf("%s %d", i18n.T("continuechat.forkAttempts"), n)).
						OnClick(func() { d.attempts.Set(n) }).
						Style(
							s.Width(28), s.Height(32), s.Padding(0), s.Radius(8),
							s.FontSize(12), s.FontWeight(s.Medium),
							s.Background(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Paper
							}),
							s.TextColor(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Paper
								}
								return app.Palette.Get().Muted
							}),
							s.BorderWidth(1),
							s.BorderColor(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Line
							}),
						)
				}
			})
		})
	})
	if task.Engine != nil && task.Engine.Name != "" {
		ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.engine"), task.Engine.Name)).Style(
			s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	promptCard(app, d, task)
}

func promptCard(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(6), s.Padding(10, 12), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ta := ui.TextAreaBase(d.prompt)
		ta.Lines(3, 9).
			OnTextKey(func(k ui.TextKey) bool {
				if k.Key != ui.KeyEnter || k.Mods == ui.Shift || ta.Composing() {
					return false
				}
				d.submitFork(app, task)
				return true
			}).
			Placeholder(func() string { return i18n.T("continuechat.forkPrompt") }).
			OnChange(func() {
				if d.err.Peek() != "" {
					d.err.Set("")
				}
			}).
			Style(
				s.Width(s.Fill), s.Padding(0),
				s.FontSize(13), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
				s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
			).
			Key("continuechat-prompt").
			Label(func() string { return i18n.T("continuechat.forkPrompt") }).
			Focus()
	})
}

func runAgainBody(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Show(func() bool { return d.loading.Get() }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(10, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Spinner().Style(s.Width(14), s.Height(14))
			ui.Text(i18n.T("continuechat.runAgainLoading")).Key("continuechat-loading").Style(
				s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	}, func() {
		brief := d.brief.Get()
		if brief == nil {
			return
		}
		ui.ScrollView().Style(
			s.Width(s.Fill), s.Height(140), s.Padding(10, 12), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Text(brief.Prompt).Key("continuechat-prompt-text").Selectable().Style(
				s.FontSize(13), s.LineHeight(1.5), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		if brief.BaseRef != "" {
			ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.forkBase"), brief.BaseRef)).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		engineName := brief.Engine
		if task.Engine != nil && task.Engine.Name != "" {
			if engineName == "" || engineName == task.Engine.ID {
				engineName = task.Engine.Name
			}
		}
		if engineName != "" {
			ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.engine"), engineName)).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}
