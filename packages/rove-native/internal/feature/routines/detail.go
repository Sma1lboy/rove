package routines

import (
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func detailPane(app *state.App, m *Model) {
	ui.Column().Style(
		s.Grow(3), s.MinWidth(0), s.Height(s.Fill), s.MinHeight(0),
		s.BorderWidth(0, 0, 0, 1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Padding(0, 0, 0, 16),
	).Children(func() {
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 24, 0), s.Gap(8)).Children(func() {
				ui.Dynamic(func() {
					_ = m.Selected.Get()
					_ = m.List.Get()
					_ = m.Runs.Get()
					_ = m.RunsFor.Get()
					_ = m.RunsLoaded.Get()
					_ = m.RunsErr.Get()
					_ = m.Engines.Get()
					_ = m.Busy.Get()
					_ = m.ShowAllPrompt.Get()
					_ = m.RunFilter.Get()
					_ = app.Tasks.Get()
					sel := m.Selected.Get()
					var a Automation
					found := false
					for _, it := range m.List.Get().Automations {
						if it.ID == sel {
							a, found = it, true
							break
						}
					}
					if !found {
						emptyNote(app, i18n.T("routines.noSelection"))
						return
					}
					routineDetail(app, m, a)
				})
			})
		})
	})
}

func routineDetail(app *state.App, m *Model, a Automation) {
	now := time.Now()
	busy := m.BusyKey("toggle:"+a.ID) || m.BusyKey("run:"+a.ID) || m.BusyKey("delete:"+a.ID) || m.BusyKey("engine:"+a.ID)

	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(a.Name).Style(
			s.FontSize(kit.Type(app).Display), s.FontWeight(s.Bold), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		stateKey := "routines.active"
		if !a.Enabled {
			stateKey = "routines.paused"
		}
		ui.Text(func() string { return i18n.T(stateKey) }).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if !a.Enabled {
					return p.Warning
				}
				return p.Muted
			}),
		)
		toggleKey, toggleLabel := "routines-pause", "routines.pause"
		if !a.Enabled {
			toggleKey, toggleLabel = "routines-enable", "routines.enable"
		}
		on := ui.NewSignal(a.Enabled)
		ui.Watch(on.Get, func(v, prev bool) {
			if v != prev && v != a.Enabled && !m.BusyKey("toggle:"+a.ID) {
				m.ToggleEnabled(a.ID)
			}
		})
		sw := ui.Switch(on, "").Key(toggleKey).Label(func() string { return i18n.T(toggleLabel) })
		if busy {
			sw = sw.Disabled(true)
		}
		sw.Style(s.Disabled(s.Opacity(0.5)))
		kit.Button(app, kit.ButtonProps{Key: "routines-run-now", Label: func() string { return i18n.T("routines.runNow") }, Disabled: func() bool { return busy }, OnClick: func() {
			m.RunNow(a.ID)
		}})
		if a.Script == nil {
			kit.IconButton(app, kit.IconButtonProps{Key: "routines-edit", Icon: "pencil", Label: func() string { return i18n.T("routines.edit") }, Disabled: func() bool { return busy }, OnClick: func() {
				m.OpenEdit(a)
			}})
		}
		menuOpen := ui.NewSignal(false)
		ui.Box().Style(
			s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
			s.Cursor(s.CursorPointer), s.Background(func() s.Color {
				if menuOpen.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).PopoverMenuButton(func(mu *ui.Menu) {
			mu.Item(i18n.T("routines.deleteRoutine")).Danger().Disabled(busy).OnClick(m.RequestDelete)
		}, ui.PopoverMenuButtonOptions{Open: menuOpen}).Key("routines-more").Role(ui.RoleButton).
			Label(func() string { return i18n.T("routines.more") }).Children(func() {
			icons.Icon("dots").Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
	})

	trigger := i18n.T("routines.triggerSchedule")
	switch a.TriggerMode() {
	case "event":
		trigger = i18n.T("routines.triggerEvent")
	case "hybrid":
		trigger = i18n.T("routines.triggerHybrid")
	}
	metaRow(app, i18n.T("routines.trigger"), func() {
		ui.Text(trigger).Style(s.FontSize(kit.Type(app).Body), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
	})
	if a.Schedule != "" {
		metaRow(app, i18n.T("routines.schedule"), func() {
			desc := describeSchedule(a.Schedule)
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
				if desc != "" {
					if a.Script == nil {
						kit.Link(app, "routines-edit-schedule", kit.Fixed(kit.Capitalize(desc)), func() { m.OpenEdit(a) }).Style(s.Margin(-4, 0, -4, -6))
					} else {
						ui.Text(kit.Capitalize(desc)).Style(s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
					}
				}
				ui.Text(a.Schedule).Style(s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			})
		})
		metaRow(app, i18n.T("routines.next"), func() {
			if a.Enabled {
				ui.Text(nextRunText(a.NextRunAt, now, m.previewFor(a.Schedule))).Style(
					s.FontSize(kit.Type(app).Body), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			} else {
				ui.Text(func() string { return i18n.T("routines.timingPaused") }).Style(s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Warning }))
			}
		})
	}
	if ev := a.EventsText(); ev != "" {
		metaRow(app, i18n.T("routines.events"), func() {
			ui.Text(ev).Style(s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
		})
	}
	if a.HasEvent() {
		metaRow(app, i18n.T("routines.webhook"), func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(a.WebhookPath()).Style(
						s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.Grow(1), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					kit.Link(app, "routines-copy-webhook", kit.Fixed(i18n.T("routines.copyWebhook")), func() {
						if m.ctx != nil {
							m.ctx.Clipboard().SetText(a.WebhookPath())
							kit.Toast(m.ctx, "success", i18n.Peek("routines.copied"))
						}
					})
				})
				ui.Text(func() string { return i18n.T("routines.webhookPathHint") }).Style(
					s.FontSize(kit.Type(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
		})
	}
	metaRow(app, i18n.T("routines.project"), func() {
		ui.Text(repoLabel(m, a.Repo)).Style(s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
	})
	if a.Script == nil {
		metaRow(app, i18n.T("routines.delivers"), func() {
			text := m.deliversText(a)
			if a.Target != nil {
				kit.Link(app, "routines-open-target", kit.Fixed(text), func() {
					m.OpenRun(a.Target.TaskID, a.Target.TabID)
				})
				return
			}
			ui.Text(text).Style(s.FontSize(kit.Type(app).Body), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
		})
		if choices := m.choicesFor(a); len(choices) > 0 {
			metaRow(app, i18n.T("routines.engine"), func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
					for idx, choice := range choices {
						i := idx
						c := choice
						label := i18n.T("routines.enginePrimary")
						if i > 0 {
							label = fill("routines.engineBackup", "n", fmt.Sprint(i))
						}
						name := m.engineName(c.vendor)
						if c.vendor == "" {
							name = i18n.T("routines.engineDefault")
						}
						valueParts := []string{name}
						if c.model != "" {
							valueParts = append(valueParts, m.modelLabel(c.vendor, c.model))
						}
						if i == 0 && a.ModelEffort != "" {
							valueParts = append(valueParts, a.ModelEffort)
						}
						ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
							ui.Text(label).Style(
								s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							ui.Text(strings.Join(valueParts, " · ")).Style(
								s.FontSize(kit.Type(app).Body), s.Grow(1), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							kit.Link(app, "routines-change-engine:"+fmt.Sprint(i), kit.Fixed(i18n.T("routines.changeEngine")), func() {
								m.OpenEngineChoice(a, i)
							})
							if len(choices) > 1 {
								kit.IconButton(app, kit.IconButtonProps{Key: "routines-engine-up:" + fmt.Sprint(i), Icon: "chevron-up", Label: func() string { return i18n.T("routines.engineEarlier") },
									Disabled: func() bool { return busy || i == 0 }, OnClick: func() { m.MoveEngineChoice(a, i, i-1) }})
								kit.IconButton(app, kit.IconButtonProps{Key: "routines-engine-down:" + fmt.Sprint(i), Icon: "chevron-down", Label: func() string { return i18n.T("routines.engineLater") },
									Disabled: func() bool { return busy || i == len(choices)-1 }, OnClick: func() { m.MoveEngineChoice(a, i, i+1) }})
								kit.IconButton(app, kit.IconButtonProps{Key: "routines-engine-remove:" + fmt.Sprint(i), Icon: "close", Label: func() string { return i18n.T("routines.engineRemove") },
									Disabled: func() bool { return busy }, OnClick: func() { m.RemoveEngineChoice(a, i) }})
							}
						})
					}
					kit.Link(app, "routines-add-backup", kit.Fixed(i18n.T("routines.engineAddBackup")), func() {
						m.OpenEngineChoice(a, len(choices))
					})
				})
			})
		}
	}
	if a.Precheck != nil {
		ui.Text(fill("routines.precheck", "command", a.Precheck.Command)).Style(
			s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}

	runs, runsLoaded, runsErr, runsFor := m.Runs.Get(), m.RunsLoaded.Get(), m.RunsErr.Get(), m.RunsFor.Get()
	showAll := m.ShowAllPrompt.Get()

	if a.Script != nil {
		sectionTitle(app, i18n.T("routines.script"))
		ui.Text(a.Script.Command).Style(
			s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.Padding(10, 12), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	} else {
		sectionTitle(app, i18n.T("routines.prompt"))
		prompt := a.Prompt
		long := strings.Count(prompt, "\n") > 4 || len([]rune(prompt)) > 320
		promptText := ui.Text(prompt).Selectable()
		promptText.Style(
			s.FontSize(kit.Type(app).Body), s.LineHeight(1.5), s.Wrap(true),
			s.Padding(8, 12), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.MaxLines(func() int {
				if long && !showAll {
					return 4
				}
				return 0
			}),
		)
		if long {
			key := "routines-show-more"
			label := "routines.showAll"
			if showAll {
				label = "routines.showLess"
			}
			kit.Link(app, key, kit.Fixed(i18n.T(label)), func() { m.ShowAllPrompt.Set(!showAll) })
		}
	}

	sectionTitle(app, i18n.T("routines.recentRuns"))
	outcome := m.RunFilter.Get()
	ui.Row().Children(func() {
		picks := []kit.Pick{}
		for _, opt := range [][2]string{
			{"", "routines.outcomeAll"},
			{"ok", "routines.outcomeOk"},
			{"blocked", "routines.outcomeBlocked"},
			{"failed", "routines.outcomeFailed"},
			{"skipped", "routines.outcomeSkipped"},
		} {
			picks = append(picks, kit.Pick{Value: opt[0], Label: func() string { return i18n.T(opt[1]) }})
		}
		kit.Segmented(app, "routines-runfilter", outcome, picks, m.RunFilter.Set)
	})
	if runsErr != "" {
		errorLine(app, fillT("routines.runsFailed", "message", runsErr))
	} else if runsFor != a.ID || !runsLoaded {
		emptyNote(app, i18n.T("routines.loadingRuns"))
	} else {
		ordered := FilterRuns(runs, outcome)
		if len(ordered) == 0 {
			if len(runs) == 0 {
				emptyNote(app, i18n.T("routines.noRuns"))
			} else {
				emptyNote(app, i18n.T("routines.runFilterEmpty"))
			}
		} else {
			limit := len(ordered)
			if limit > 30 {
				limit = 30
			}
			for i := range limit {
				runRow(app, m, ordered[i], now)
			}
			if len(ordered) > limit {
				emptyNote(app, fill("routines.moreRuns", "count", fmt.Sprint(len(ordered)-limit)))
			}
		}
	}

	sectionTitle(app, i18n.T("routines.responses"))
	if runsFor == a.ID && runsLoaded && runsErr == "" {
		var responded []Run
		for _, r := range FilterRuns(runs, "") {
			if r.Response != nil {
				responded = append(responded, r)
			}
		}
		if len(responded) == 0 {
			inlineCodeLine(app, i18n.T("routines.noResponses"))
		} else {
			for _, g := range GroupRuns(responded) {
				run := g.Runs[0]
				oldest := g.Runs[len(g.Runs)-1]
				ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(6, 0)).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
						routineDots(app, RoutineLook(run.Status, true))
						ui.Text(func() string { return i18n.T("routines.status." + run.Status) }).Style(
							s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						if len(g.Runs) > 1 {
							ui.Text(fmt.Sprintf("×%d", len(g.Runs))).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
							ui.Text(fmt.Sprintf("#%d–%d", run.RunNumber, oldest.RunNumber)).Style(
								s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						} else {
							ui.Text(fmt.Sprintf("#%d", run.RunNumber)).Style(
								s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						}
						ui.Text(whenText(now, run.Response.At)).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
					respText := ui.Text(responseDisplay(run.Response.Text)).Selectable()
					respText.Style(
						s.FontSize(kit.Type(app).Meta), s.LineHeight(1.45), s.Wrap(true), s.Padding(0, 0, 0, 21),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			}
		}
	}
}
