package routines

import (
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

var models = map[*state.App]*Model{}

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func modelFor(app *state.App) *Model {
	if m, ok := models[app]; ok {
		return m
	}
	m := newModel(app)
	models[app] = m
	return m
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if app.Page.Peek() == "routines" {
		go m.Refresh()
		if id := m.Selected.Peek(); id != "" {
			m.RefreshRuns(id)
		}
		m.StartPoll()
	}
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			routinesHeader(app, m)
			pendingSection(app, m)
			ui.Dynamic(func() {
				_ = m.Loaded.Get()
				_ = m.LoadErr.Get()
				_ = m.List.Get()
				_ = m.Filter.Get()
				_ = m.Selected.Get()
				_ = m.Runs.Get()
				_ = m.RunsFor.Get()
				_ = m.RunsLoaded.Get()
				_ = m.RunsErr.Get()
				_ = m.Engines.Get()
				_ = m.Busy.Get()
				_ = m.Notice.Get()
				_ = m.ShowAllPrompt.Get()
				_ = m.RunFilter.Get()
				_ = app.Tasks.Get()
				ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Gap(16), s.Padding(0, 24, 16, 24), s.Align(s.Start)).Children(func() {
					listPane(app, m)
					detailPane(app, m)
				})
				ui.Show(func() bool { return m.Notice.Get() != "" }, func() {
					ui.Text(func() string { return m.Notice.Get() }).Style(
						s.FontSize(typeScale(app).Meta), s.Padding(6, 24), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
			})
		})
	})
	deleteDialog(app, m)
	engineDialog(app, m)
	composerDialog(app, m)
	pageShortcuts(m)
}

func pageShortcuts(m *Model) {
	blocked := func() bool {
		return m.ComposerOpen.Peek() || m.DeleteOpen.Peek() || m.EnginePickOpen.Peek()
	}
	ui.Shortcut(0, ui.KeyJ, func() {
		if blocked() {
			return
		}
		m.step(1)
	})
	ui.Shortcut(0, ui.KeyDown, func() {
		if blocked() {
			return
		}
		m.step(1)
	})
	ui.Shortcut(0, ui.KeyK, func() {
		if blocked() {
			return
		}
		m.step(-1)
	})
	ui.Shortcut(0, ui.KeyUp, func() {
		if blocked() {
			return
		}
		m.step(-1)
	})
	ui.Shortcut(0, ui.KeyN, func() {
		if blocked() {
			return
		}
		m.OpenCreate()
	})
	ui.Shortcut(0, ui.KeyR, func() {
		if blocked() {
			return
		}
		m.Refresh()
		if id := m.Selected.Peek(); id != "" {
			m.RefreshRuns(id)
		}
	})
	ui.Shortcut(0, ui.KeyE, func() {
		if blocked() {
			return
		}
		if id := m.Selected.Peek(); id != "" {
			m.ToggleEnabled(id)
		}
	})
	ui.Shortcut(0, ui.KeyS, func() {
		if blocked() {
			return
		}
		if id := m.Selected.Peek(); id != "" {
			m.RunNow(id)
		}
	})
	ui.Shortcut(0, ui.KeyD, func() {
		if blocked() {
			return
		}
		m.RequestDelete()
	})
	ui.Shortcut(0, ui.KeyEnter, func() {
		if blocked() {
			return
		}
		runs := m.Runs.Peek()
		if m.RunsFor.Peek() != m.Selected.Peek() {
			return
		}
		ordered := FilterRuns(runs, "")
		if len(ordered) == 0 {
			return
		}
		if ordered[0].TaskID != "" {
			m.OpenRun(ordered[0].TaskID, ordered[0].TabID)
		} else {
			m.Notice.Set(i18n.Peek("routines.latestRunNoTask"))
		}
	})
}

func (m *Model) step(by int) {
	rows := VisibleRows(m.List.Peek(), m.Filter.Peek())
	if len(rows) == 0 {
		return
	}
	at := 0
	cur := m.Selected.Peek()
	found := false
	for i, a := range rows {
		if a.ID == cur {
			at = i
			found = true
			break
		}
	}
	if !found {
		if by < 0 {
			at = len(rows) - 1
		}
		m.Select(rows[at].ID)
		return
	}
	at += by
	if at < 0 {
		at = 0
	}
	if at >= len(rows) {
		at = len(rows) - 1
	}
	m.Select(rows[at].ID)
}

func routinesHeader(app *state.App, m *Model) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(20, 24, 8, 24), s.Gap(12), s.Align(s.Start),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(func() string { return i18n.T("routines.title") }).Style(
				s.FontSize(typeScale(app).Display), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Dynamic(func() {
				rep := m.List.Get()
				filter := m.Filter.Get()
				rows := VisibleRows(rep, filter)
				need := 0
				for _, a := range rows {
					if RoutineNeedsYou(rep, a.ID) {
						need++
					}
				}
				if need == 0 {
					return
				}
				ui.Text(func() string {
					return fillT("routines.needYouCount", "count", fmt.Sprint(need), "total", fmt.Sprint(len(rows)))
				}).Style(
					s.FontSize(typeScale(app).Body), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
		primaryPlusButton(app, "routines-new", func() string { return i18n.T("routines.newRoutine") }, m.OpenCreate)
	})
}

func primaryPlusButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(32), s.Padding(0, 14), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.Accent.Mix(p.Ink, 0.1)
			}
			return p.Accent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
			icons.Icon("plus").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
			ui.Text(label).Style(
				s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
			)
		})
	})
}

func listPane(app *state.App, m *Model) {
	ui.Column().Style(s.Grow(2), s.MinWidth(260), s.Height(s.Fill), s.MinHeight(0), s.Gap(10)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Gap(2), s.Padding(2), s.Radius(10), s.Align(s.Center),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			labels := []string{"routines.filterAll", "routines.filterSchedule", "routines.filterEvent"}
			for i, key := range labels {
				idx := i
				active := func() bool { return m.Filter.Get() == idx }
				ui.Box().Style(
					s.Grow(1), s.Height(26), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if active() {
							return app.Palette.Get().Surface
						}
						return s.Transparent
					}),
				).OnClick(func() { m.SetFilter(idx) }).Key(fmt.Sprintf("routines-filter:%d", i)).Role(ui.RoleButton).
					Label(func() string { return i18n.T(key) }).Children(func() {
					ui.Text(func() string { return i18n.T(key) }).Style(
						s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if active() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(0, 0, 12, 0)).Children(func() {
				if err := m.LoadErr.Get(); err != "" {
					errorLine(app, fillT("routines.loadFailed", "message", err))
					linkButton(app, "routines-retry", i18n.T("routines.retry"), m.Refresh, app.Palette.Get().Accent)
					return
				}
				if !m.Loaded.Get() {
					emptyNote(app, i18n.T("routines.loading"))
					return
				}
				rep := m.List.Get()
				if len(rep.Automations) == 0 {
					emptyNote(app, i18n.T("routines.empty"))
					emptyNote(app, i18n.T("routines.emptyHint"))
					return
				}
				filter := m.Filter.Get()
				sections := Sections(rep, filter)
				visible := 0
				for _, sec := range sections {
					visible += len(sec.Rows)
				}
				if visible == 0 {
					emptyNote(app, i18n.T("routines.filterEmpty"))
					return
				}
				now := time.Now()
				for _, sec := range sections {
					if len(sec.Rows) == 0 {
						continue
					}
					ui.Row().Style(s.Width(s.Fill), s.Padding(10, 6, 4, 6), s.Gap(6), s.Align(s.Center)).Children(func() {
						ui.Text(func() string { return i18n.T(sec.Key) }).Style(
							s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						ui.Text(fmt.Sprint(len(sec.Rows))).Style(
							s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					})
					for _, a := range sec.Rows {
						routineRow(app, m, rep, a, now)
					}
				}
			})
		})
	})
}

func routineRow(app *state.App, m *Model, rep RoutinesReply, a Automation, now time.Time) {
	hovered := ui.NewSignal(false)
	active := func() bool { return m.Selected.Get() == a.ID }
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 10), s.Radius(8), s.Gap(2),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active() {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() { m.Select(a.ID) }).Key("routine-row:" + a.ID).
		Role(ui.RoleButton).Label(a.Name).Children(func() {
		last := rep.LastRunStatus[a.ID]
		timing := i18n.T("routines.paused")
		if a.Enabled {
			if a.NextRunAt != "" {
				timing = whenText(now, a.NextRunAt)
			} else {
				timing = i18n.T("routines.eventBadge")
			}
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(a.Name).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if !a.Enabled {
						return p.Muted
					}
					return p.Ink
				}),
			)
			ui.Text(timing).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			routineDots(app, RoutineLook(last, a.Enabled))
		})
		sub := []string{repoLabel(m, a.Repo), m.triggerSub(a)}
		if _, short, ok := routineEngineText(a, m.engineName, i18n.T("routines.engineDefault")); ok && short != "" {
			sub = append(sub, short)
		}
		ui.Text(strings.Join(sub, " · ")).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		if failure, ok := rep.LastFailure[a.ID]; ok && RoutineNeedsYou(rep, a.ID) {
			summary, _ := runErrorText(failure.Reason)
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text(fillT("routines.failedAt", "when", whenText(now, failure.At))).Style(
					s.FontSize(typeScale(app).Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
				ui.Text(summary).Style(
					s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
		}
	})
}

func (m *Model) triggerSub(a Automation) string {
	cron := a.Schedule
	if desc := describeSchedule(a.Schedule); desc != "" {
		cron = desc
	}
	events := a.EventsText()
	if events != "" {
		events = "on " + events
	}
	switch {
	case cron != "" && events != "":
		return cron + " + " + events
	case events != "":
		return events
	}
	return cron
}

func detailPane(app *state.App, m *Model) {
	ui.Column().Style(
		s.Grow(3), s.MinWidth(0), s.Height(s.Fill), s.MinHeight(0),
		s.BorderWidth(0, 0, 0, 1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Padding(0, 0, 0, 16),
	).Children(func() {
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 24, 0), s.Gap(8)).Children(func() {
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
}

func routineDetail(app *state.App, m *Model, a Automation) {
	now := time.Now()
	busy := m.BusyKey("toggle:"+a.ID) || m.BusyKey("run:"+a.ID) || m.BusyKey("delete:"+a.ID) || m.BusyKey("engine:"+a.ID)

	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(a.Name).Style(
			s.FontSize(typeScale(app).Display), s.FontWeight(s.Bold), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		stateKey := "routines.active"
		if !a.Enabled {
			stateKey = "routines.paused"
		}
		ui.Text(func() string { return i18n.T(stateKey) }).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true),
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
		pill(app, "routines-run-now", func() string { return i18n.T("routines.runNow") }, true, func() bool { return busy }, func() {
			m.RunNow(a.ID)
		})
		if a.Script == nil {
			iconButton(app, "routines-edit", "pencil", func() string { return i18n.T("routines.edit") }, func() bool { return busy }, func() {
				m.OpenEdit(a)
			})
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
		ui.Text(trigger).Style(s.FontSize(typeScale(app).Body), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
	})
	if a.Schedule != "" {
		metaRow(app, i18n.T("routines.schedule"), func() {
			desc := describeSchedule(a.Schedule)
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
				if desc != "" {
					if a.Script == nil {
						linkButton(app, "routines-edit-schedule", desc, func() { m.OpenEdit(a) }, app.Palette.Get().Ink)
					} else {
						ui.Text(desc).Style(s.FontSize(typeScale(app).Body), s.TextColor(app.Palette.Get().Ink))
					}
				}
				ui.Text(a.Schedule).Style(s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.TextColor(app.Palette.Get().Muted))
			})
		})
		metaRow(app, i18n.T("routines.next"), func() {
			if a.Enabled {
				ui.Text(nextRunText(a.NextRunAt, now, m.previewFor(a.Schedule))).Style(
					s.FontSize(typeScale(app).Body), s.Wrap(true), s.TextColor(app.Palette.Get().Ink),
				)
			} else {
				ui.Text(i18n.T("routines.paused")).Style(s.FontSize(typeScale(app).Body), s.TextColor(app.Palette.Get().Warning))
			}
		})
	}
	if ev := a.EventsText(); ev != "" {
		metaRow(app, i18n.T("routines.events"), func() {
			ui.Text(ev).Style(s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
		})
	}
	if a.HasEvent() {
		metaRow(app, i18n.T("routines.webhook"), func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(a.WebhookPath()).Style(
						s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Grow(1), s.Wrap(true),
						s.TextColor(app.Palette.Get().Ink),
					)
					linkButton(app, "routines-copy-webhook", i18n.T("routines.copyWebhook"), func() {
						if m.ctx != nil {
							m.ctx.Clipboard().SetText(a.WebhookPath())
							m.toastNow("success", i18n.Peek("routines.copied"))
						}
					}, app.Palette.Get().Accent)
				})
				ui.Text(i18n.T("routines.webhookPathHint")).Style(
					s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(app.Palette.Get().Subtle),
				)
			})
		})
	}
	metaRow(app, i18n.T("routines.project"), func() {
		ui.Text(repoLabel(m, a.Repo)).Style(s.FontSize(typeScale(app).Body), s.TextColor(app.Palette.Get().Ink))
	})
	if a.Script == nil {
		metaRow(app, i18n.T("routines.delivers"), func() {
			text := m.deliversText(a)
			if a.Target != nil {
				linkButton(app, "routines-open-target", text, func() {
					m.OpenRun(a.Target.TaskID, a.Target.TabID)
				}, app.Palette.Get().Accent)
				return
			}
			ui.Text(text).Style(s.FontSize(typeScale(app).Body), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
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
								s.FontSize(typeScale(app).Meta), s.SingleLine(true),
								s.TextColor(app.Palette.Get().Muted),
							)
							ui.Text(strings.Join(valueParts, " · ")).Style(
								s.FontSize(typeScale(app).Body), s.Grow(1), s.Wrap(true), s.TextColor(app.Palette.Get().Ink),
							)
							linkButton(app, "routines-change-engine:"+fmt.Sprint(i), i18n.T("routines.changeEngine"), func() {
								m.OpenEngineChoice(a, i)
							}, app.Palette.Get().Accent)
							if len(choices) > 1 && i > 0 {
								iconButton(app, "routines-engine-up:"+fmt.Sprint(i), "arrow-up", func() string { return i18n.T("routines.engineEarlier") },
									func() bool { return busy || i == 1 }, func() { m.MoveEngineChoice(a, i, i-1) })
								iconButton(app, "routines-engine-down:"+fmt.Sprint(i), "arrow-down", func() string { return i18n.T("routines.engineLater") },
									func() bool { return busy || i == len(choices)-1 }, func() { m.MoveEngineChoice(a, i, i+1) })
								iconButton(app, "routines-engine-remove:"+fmt.Sprint(i), "x", func() string { return i18n.T("routines.engineRemove") },
									func() bool { return busy }, func() { m.RemoveEngineChoice(a, i) })
							}
						})
					}
					linkButton(app, "routines-add-backup", i18n.T("routines.engineAddBackup"), func() {
						m.OpenEngineChoice(a, len(choices))
					}, app.Palette.Get().Accent)
				})
			})
		}
	}
	if a.Precheck != nil {
		ui.Text(fill("routines.precheck", "command", a.Precheck.Command)).Style(
			s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
		)
	}

	runs, runsLoaded, runsErr, runsFor := m.Runs.Get(), m.RunsLoaded.Get(), m.RunsErr.Get(), m.RunsFor.Get()
	showAll := m.ShowAllPrompt.Get()

	if a.Script != nil {
		sectionTitle(app, i18n.T("routines.script"))
		ui.Text(a.Script.Command).Style(
			s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Wrap(true), s.Padding(10, 12), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	} else {
		sectionTitle(app, i18n.T("routines.prompt"))
		prompt := a.Prompt
		long := strings.Count(prompt, "\n") > 4 || len([]rune(prompt)) > 320
		promptText := ui.Text(prompt).Selectable()
		promptText.Style(
			s.FontSize(typeScale(app).Body), s.LineHeight(1.5), s.Wrap(true),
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
			linkButton(app, key, i18n.T(label), func() { m.ShowAllPrompt.Set(!showAll) }, app.Palette.Get().Accent)
		}
	}

	sectionTitle(app, i18n.T("routines.recentRuns"))
	outcome := m.RunFilter.Get()
	ui.Row().Style(
		s.Width(s.Fill), s.Gap(2), s.Padding(2), s.Radius(10), s.Align(s.Center),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		for _, opt := range []struct{ id, key string }{
			{"", "routines.outcomeAll"},
			{"ok", "routines.outcomeOk"},
			{"blocked", "routines.outcomeBlocked"},
			{"failed", "routines.outcomeFailed"},
			{"skipped", "routines.outcomeSkipped"},
		} {
			value := opt.id
			active := outcome == value
			ui.Box().Style(
				s.Padding(4, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if active {
						return app.Palette.Get().Surface
					}
					return s.Transparent
				}),
			).OnClick(func() { m.RunFilter.Set(value) }).Key("routines-runfilter:" + value).
				Role(ui.RoleButton).Label(func() string { return i18n.T(opt.key) }).Children(func() {
				ui.Text(func() string { return i18n.T(opt.key) }).Style(
					s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color {
						if active {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Muted
					}),
				)
			})
		}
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
						ui.Text(i18n.T("routines.status."+run.Status)).Style(
							s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
						)
						if len(g.Runs) > 1 {
							ui.Text(fmt.Sprintf("×%d", len(g.Runs))).Style(s.FontSize(typeScale(app).Meta), s.TextColor(app.Palette.Get().Subtle))
							ui.Text(fmt.Sprintf("#%d–%d", run.RunNumber, oldest.RunNumber)).Style(
								s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.TextColor(app.Palette.Get().Subtle),
							)
						} else {
							ui.Text(fmt.Sprintf("#%d", run.RunNumber)).Style(
								s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.TextColor(app.Palette.Get().Subtle),
							)
						}
						ui.Text(whenText(now, run.Response.At)).Style(s.FontSize(typeScale(app).Meta), s.TextColor(app.Palette.Get().Muted))
					})
					respText := ui.Text(responseDisplay(run.Response.Text)).Selectable()
					respText.Style(
						s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.LineHeight(1.45), s.Wrap(true),
						s.Padding(8, 10), s.Radius(8),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			}
		}
	}
}

func (m *Model) previewFor(schedule string) PreviewReply {
	p := m.Preview.Peek()
	if p.TimeZone != "" && strings.Join(splitFields(schedule), " ") == strings.Join(splitFields(m.FormSchedule.Peek()), " ") {
		return p
	}
	return PreviewReply{}
}

func runRow(app *state.App, m *Model, run Run, now time.Time) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(4, 0)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			routineDots(app, RoutineLook(run.Status, true))
			ui.Text(i18n.T("routines.status."+run.Status)).Style(
				s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
			)
			ui.Text(fmt.Sprintf("#%d", run.RunNumber)).Style(
				s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.TextColor(app.Palette.Get().Subtle),
			)
			ui.Text(whenText(now, run.At)).Style(s.FontSize(typeScale(app).Meta), s.TextColor(app.Palette.Get().Muted))
			if run.Trigger != "" {
				srcKey := "routines.source" + strings.ToUpper(run.Trigger[:1]) + run.Trigger[1:]
				ui.Text(i18n.T(srcKey)).Style(s.FontSize(typeScale(app).Meta), s.TextColor(app.Palette.Get().Subtle))
			}
			if run.TaskID != "" {
				linkButton(app, "routines-run-open:"+run.ID, i18n.T("routines.openRun"), func() {
					m.OpenRun(run.TaskID, run.TabID)
				}, app.Palette.Get().Accent)
			}
		})
		if run.Blocked != nil && run.Blocked.Reason != "" {
			reasonKey := "routines.blocked." + run.Blocked.Reason
			reason := i18n.Peek(reasonKey)
			if strings.HasPrefix(reason, "routines.") {
				reason = run.Blocked.Reason
			}
			ui.Text(fill("routines.blockedRun", "reason", reason)).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(app.Palette.Get().Warning),
			)
		}
		if run.Error != "" {
			summary, _ := runErrorText(run.Error)
			ui.Text(summary).Style(s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(app.Palette.Get().Warning))
		}
		if run.PrecheckResult != nil {
			precheckDetail(app, run.PrecheckResult)
		}
	})
}

func precheckDetail(app *state.App, result *PrecheckResult) {
	exit := i18n.Peek("routines.precheckTimedOut")
	if !result.TimedOut {
		code := "?"
		if result.ExitCode != nil {
			code = fmt.Sprint(*result.ExitCode)
		}
		exit = fill("routines.precheckExited", "code", code)
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(6, 0)).Children(func() {
		ui.Text(fill("routines.precheckDetail", "exit", exit, "duration", fmt.Sprintf("%.0f", result.DurationMs))).Style(
			s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
		)
		streams := []struct{ label, text string }{
			{"routines.precheckStdout", result.Stdout},
			{"routines.precheckStderr", result.Stderr},
		}
		any := false
		for _, st := range streams {
			if strings.TrimSpace(st.text) == "" {
				continue
			}
			any = true
			lines := strings.Split(strings.TrimRight(st.text, " \n\t\r"), "\n")
			if len(lines) > 10 {
				lines = lines[len(lines)-10:]
			}
			streamText := ui.Text(i18n.Peek(st.label) + ": " + strings.Join(lines, "\n")).Selectable()
			streamText.Style(
				s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Wrap(true),
				s.Padding(6, 8), s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		if !any {
			emptyNote(app, i18n.Peek("routines.precheckNoOutput"))
		}
	})
}

func metaRow(app *state.App, label string, value func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Meta), s.Width(96), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(value)
	})
}

func sectionTitle(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.Padding(8, 0, 2, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func routineDots(app *state.App, look string) {
	ui.Box().Style(
		s.Width(11), s.Height(11), s.NoShrink(true),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Get()
		color := pal.Muted
		switch look {
		case "error":
			color = pal.Error
		case "waiting":
			color = pal.Warning
		case "done":
			color = pal.Success
		}
		var lv [9]float32
		for i := range lv {
			lv[i] = 0.12
		}
		switch look {
		case "error":
			for _, i := range []int{0, 4, 8, 2, 6} {
				lv[i] = 1
			}
		case "waiting":
			for i := range lv {
				lv[i] = 1
			}
		case "done":
			for i := range lv {
				lv[i] = 0.4
			}
			for _, i := range []int{3, 7, 5, 2} {
				lv[i] = 1
			}
		default:
			for _, i := range []int{1, 2, 5, 8, 7, 6, 3, 0} {
				lv[i] = 0.6
			}
		}
		ox := r.X + (r.W-11)/2
		oy := r.Y + (r.H-11)/2
		for i, level := range lv {
			if level <= 0 {
				continue
			}
			col, row := float32(i%3), float32(i/3)
			p.Fill(ui.Rect{X: ox + col*4, Y: oy + row*4, W: 3, H: 3}, color.Alpha(level), 1.5)
		}
	})
}

func inlineCodeLine(app *state.App, text string) {
	parts := strings.Split(text, "`")
	ui.Row().Style(s.Width(s.Fill), s.Gap(0), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for i, part := range parts {
			if part == "" {
				continue
			}
			if i%2 == 1 {
				ui.Text(part).Style(
					s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.SingleLine(true),
					s.Padding(1, 4), s.Radius(4),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			} else {
				ui.Text(part).Style(
					s.FontSize(typeScale(app).Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		}
	})
}

func pill(app *state.App, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(28), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Opacity(func() float32 {
			if disabled != nil && disabled() {
				return 0.5
			}
			return 1
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if primary {
				if hovered.Get() {
					return p.Accent.Mix(p.Ink, 0.1)
				}
				return p.Accent
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
		s.BorderWidth(func() float32 {
			if primary {
				return 0
			}
			return 1
		}),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled != nil && disabled() {
			return
		}
		onClick()
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if primary {
					return p.Paper
				}
				return p.Ink
			}),
		)
	})
}

func iconButton(app *state.App, key, iconName string, label func() string, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Opacity(func() float32 {
			if disabled != nil && disabled() {
				return 0.5
			}
			return 1
		}),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled != nil && disabled() {
			return
		}
		onClick()
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func linkButton(app *state.App, key string, label string, onClick func(), color s.Color) ui.Element {
	return ui.Text(label).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.Cursor(s.CursorPointer),
		s.TextColor(func() s.Color { return color }),
	).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label)
}

func errorLine(app *state.App, msg string) {
	ui.Text(msg).Role(ui.RoleAlert).Style(
		s.FontSize(typeScale(app).Meta), s.Wrap(true),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			return p.Error.Mix(p.Ink, 0.15)
		}),
	)
}

func emptyNote(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(typeScale(app).Body), s.Wrap(true), s.Padding(6, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}
