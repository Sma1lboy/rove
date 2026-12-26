package routines

import (
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

func deleteDialog(app *state.App, m *Model) {
	ui.AlertDialog(m.DeleteOpen,
		func() string { return i18n.T("routines.deleteTitle") },
		func() string {
			a, ok := m.SelectedRoutine()
			if !ok {
				return ""
			}
			return fillT("routines.deleteBody", "name", a.Name)
		},
		ui.AlertButton{Label: i18n.Peek("routines.cancel")},
		ui.AlertButton{Label: i18n.Peek("routines.deleteButton"), Destructive: true, OnClick: m.DeleteCurrent},
	)
}

func composerDialog(app *state.App, m *Model) {
	ui.Dialog(m.ComposerOpen, func(panel ui.Element) {
		panel.Label(func() string {
			if m.ComposerEdit.Get() == "" {
				return i18n.T("routines.newTitle")
			}
			return i18n.T("routines.editRoutine")
		}).Style(
			s.Width(620), s.MaxWidth(s.Percent(94)), s.Height(660), s.MaxHeight(s.Percent(90)),
			s.Padding(18, 20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string {
				if m.ComposerEdit.Get() == "" {
					return i18n.T("routines.newTitle")
				}
				return i18n.T("routines.editRoutine")
			}).Style(
				s.FontSize(typeScale(app).Display), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			closeDialogButton(app, "routines-form-close", m.CloseComposer)
		})
		ui.Watch(func() string { return m.FormRepo.Get() }, func(repo, _ string) {
			if target := m.FormTargetTask.Peek(); target != "" && !m.targetMatchesRepo(target, repo) {
				m.FormTargetTask.Set("")
			}
		})
		ui.Watch(func() string { return m.FormEngine.Get() }, func(eng, _ string) {
			if cur := m.FormModel.Peek(); cur != "" && !m.engineHasModel(eng, cur) {
				m.FormModel.Set("")
			}
			if cur := m.FormEffort.Peek(); cur != "" && !m.engineHasEffort(eng, cur) {
				m.FormEffort.Set("")
			}
		})
		ui.Watch(func() string { return m.FormInterval.Get() }, func(v, prev string) {
			if prev != "" && m.FormKind.Peek() == "interval" {
				m.setScheduleFromPick()
			}
		})
		ui.Watch(func() string { return m.FormDay.Get() }, func(v, prev string) {
			if prev != "" && m.FormKind.Peek() == "monthly" {
				m.setScheduleFromPick()
			}
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Padding(0, 6, 0, 0)).Children(func() {
				fieldLabel(app, i18n.T("routines.fieldName"))
				name := rTextInput(app, m.FormName, "routines-form-name", i18n.T("routines.fieldName"),
					i18n.T("routines.namePlaceholder"), nil, func() { m.clearFormError() })
				name.Focus()
				ui.Dynamic(func() {
					if m.ComposerEdit.Get() != "" {
						return
					}
					_ = m.Repos.Get()
					_ = app.Tasks.Get()
					repo := m.FormRepo.Get()
					repos := m.Repos.Get()
					opts := append([]string{""}, repos...)
					fieldLabel(app, i18n.T("routines.fieldRepo"))
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
						for _, opt := range opts {
							value := opt
							active := repo == value
							label := repoLabel(m, value)
							if value == "" {
								label = i18n.Peek("routines.noProject")
							}
							key := "routines-form-repo:" + value
							if value == "" {
								key = "routines-form-repo:none"
							}
							chipPill(app, key, func() string { return label }, active, func() {
								m.repoTouched = true
								m.FormRepo.Set(value)
								m.FormTargetTask.Set("")
								m.clearFormError()
							})
						}
					})
					if repo == "" {
						return
					}
					tasks := tasksInRepo(app, repo)
					target := m.FormTargetTask.Get()
					fieldLabel(app, i18n.T("routines.fieldTarget"))
					tOpts := []string{""}
					for _, t := range tasks {
						tOpts = append(tOpts, t.ID)
					}
					tsel := ui.SelectNamed(m.FormTargetTask, tOpts, func(v string) string {
						if v == "" {
							return i18n.T("routines.targetFresh")
						}
						for _, t := range tasks {
							if t.ID == v {
								if t.Label != "" {
									return t.Label
								}
								return t.Title
							}
						}
						return v
					})
					tsel.Style(s.Width(s.Fill), s.Height(34)).Key("routines-form-target").
						Label(func() string { return i18n.T("routines.fieldTarget") })
					if target != "" {
						fieldLabel(app, i18n.T("routines.fieldTargetTab"))
						rTextInput(app, m.FormTargetTab, "routines-form-target-tab", i18n.T("routines.fieldTargetTab"), "tab-1", nil, nil)
					}
				})
				ui.Dynamic(func() {
					if m.ComposerEdit.Get() != "" || m.FormTargetTask.Get() != "" {
						return
					}
					_ = m.Engines.Get()
					_ = m.FormInitEngine.Get()
					_ = m.FormEngine.Get()
					_ = m.FormModel.Get()
					_ = m.FormEffort.Get()
					allowDefault := m.FormInitEngine.Get() == ""
					fieldLabel(app, i18n.T("routines.engineField"))
					if len(m.engines()) == 0 {
						emptyNote(app, i18n.T("routines.noEngines"))
						return
					}
					enginePickers(app, m, m.FormEngine, m.FormModel, m.FormEffort, "routines-form", allowDefault)
				})
				fieldLabel(app, i18n.T("routines.fieldPrompt"))
				rTextArea(app, m.FormPrompt, "routines-form-prompt", i18n.T("routines.fieldPrompt"),
					i18n.T("routines.promptPlaceholder"), 84, 240, func() { m.clearFormError() })
				ui.Dynamic(func() {
					if m.ComposerEdit.Get() != "" {
						return
					}
					fieldLabel(app, i18n.T("routines.fieldTrigger"))
					mode := m.FormMode.Get()
					ui.Row().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
						for _, opt := range []struct{ id, key string }{
							{"schedule", "routines.triggerSchedule"},
							{"event", "routines.triggerEvent"},
						} {
							id := opt.id
							active := mode == id
							ui.Box().Style(
								s.Height(28), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
								s.Cursor(s.CursorPointer),
								s.Background(func() s.Color {
									if active {
										return app.Palette.Get().Accent
									}
									return app.Palette.Get().Inset
								}),
								s.BorderWidth(func() float32 {
									if active {
										return 0
									}
									return 1
								}),
								s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							).OnClick(func() {
								m.FormMode.Set(id)
								m.FormErr.Set("")
								if id == "schedule" {
									m.PreviewSchedule(m.FormSchedule.Peek())
								} else if m.FormEventKind.Peek() == "" {
									m.FormEventKind.Set("ci_failed")
								}
							}).Key("routines-form-mode:" + id).Role(ui.RoleButton).
								Label(func() string { return i18n.T(opt.key) }).Children(func() {
								ui.Text(func() string { return i18n.T(opt.key) }).Style(
									s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
									s.TextColor(func() s.Color {
										if active {
											return app.Palette.Get().Paper
										}
										return app.Palette.Get().Muted
									}),
								)
							})
						}
					})
				})
				ui.Dynamic(func() {
					if m.FormMode.Get() != "schedule" {
						return
					}
					fieldLabel(app, i18n.T("routines.fieldSchedule"))
					scheduleEditor(app, m)
				})
				ui.Dynamic(func() {
					if m.FormMode.Get() != "event" {
						return
					}
					kind := m.FormEventKind.Get()
					fieldLabel(app, i18n.T("routines.fieldEventKind"))
					sel := ui.SelectNamed(m.FormEventKind, eventKinds, func(v string) string {
						return i18n.T("routines.eventKinds." + v)
					})
					sel.Style(s.Width(s.Fill), s.Height(34)).Key("routines-form-event-kind").
						Label(func() string { return i18n.T("routines.fieldEventKind") })
					fieldLabel(app, i18n.T("routines.fieldEventFilter"))
					rTextInput(app, m.FormEventFilter, "routines-form-event-filter", i18n.T("routines.fieldEventFilter"),
						i18n.T("routines.eventPh."+kind), nil, func() { m.clearFormError() })
				})
				ui.Dynamic(func() {
					if e := m.FormErr.Get(); e != "" {
						errorLine(app, e)
					}
				})
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(10), s.Align(s.Center)).Children(func() {
			linkButton(app, "routines-form-cancel", i18n.Peek("routines.cancel"), m.CloseComposer, app.Palette.Get().Muted)
			pill(app, "routines-form-submit", func() string {
				if m.ComposerEdit.Get() != "" {
					return i18n.T("routines.save")
				}
				return i18n.T("routines.create")
			}, true, func() bool {
				return m.BusyKey("composer")
			}, m.SubmitComposer)
		})
	})
}

func chipPill(app *state.App, key string, label func() string, active bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(28), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Accent
				}
				return p.Muted
			}),
		)
	})
}

func closeDialogButton(app *state.App, key string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).
		Label(func() string { return i18n.T("routines.close") }).Children(func() {
		icons.Icon("close").Style(s.Width(15), s.Height(15), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}

func fieldLabel(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func rTextInput(app *state.App, sig *ui.Signal[string], key, label, placeholder string, onEnter, onChange func()) ui.Element {
	el := ui.TextInput(sig)
	el.Placeholder(func() string { return placeholder }).MaxLength(4000)
	if onEnter != nil {
		el.OnSubmit(onEnter)
	}
	if onChange != nil {
		el.OnChange(onChange)
	}
	return el.Style(
		s.Width(s.Fill), s.Height(34), s.Padding(0, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(typeScale(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	).Key(key).Label(func() string { return label })
}

func rTextArea(app *state.App, sig *ui.Signal[string], key, label, placeholder string, minH, maxH float32, onChange func()) ui.Element {
	el := ui.TextArea(sig)
	el.Lines(3, 8).Placeholder(func() string { return placeholder })
	if onChange != nil {
		el.OnChange(onChange)
	}
	return el.Style(
		s.Width(s.Fill), s.MinHeight(minH), s.MaxHeight(maxH), s.Padding(8, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(typeScale(app).Body), s.LineHeight(1.45), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	).Key(key).Label(func() string { return label })
}

func (m *Model) clearFormError() {
	if m.FormErr.Peek() != "" {
		m.FormErr.Set("")
	}
}

func (m *Model) formProblemTracked() string {
	if strings.TrimSpace(m.FormName.Get()) == "" {
		return "routines.missingName"
	}
	if strings.TrimSpace(m.FormPrompt.Get()) == "" {
		return "routines.missingPrompt"
	}
	if m.ComposerEdit.Get() == "" {
		if m.FormTargetTask.Get() != "" && !validTabID(m.FormTargetTab.Get()) {
			return "routines.missingTargetTab"
		}
	}
	if m.FormMode.Get() == "event" {
		kind := m.FormEventKind.Get()
		ok := false
		for _, k := range eventKinds {
			if k == kind {
				ok = true
			}
		}
		if !ok {
			return "routines.missingEvent"
		}
		return ""
	}
	if !cronShapeValid(m.FormSchedule.Get()) {
		return "routines.missingSchedule"
	}
	return ""
}

func (m *Model) engines() []Engine {
	return m.Engines.Peek()
}

func (m *Model) engineByID(id string) (Engine, bool) {
	for _, e := range m.Engines.Peek() {
		if e.ID == id {
			return e, true
		}
	}
	return Engine{}, false
}

func (m *Model) engineHasModel(engineID, modelID string) bool {
	if engineID == "" || modelID == "" {
		return true
	}
	e, ok := m.engineByID(engineID)
	if !ok {
		return true
	}
	for _, mo := range e.Models {
		if mo.ID == modelID {
			return true
		}
	}
	return false
}

func (m *Model) engineHasEffort(engineID, effort string) bool {
	if engineID == "" || effort == "" {
		return true
	}
	e, ok := m.engineByID(engineID)
	if !ok {
		return true
	}
	for _, lv := range e.EffortLevels {
		if lv == effort {
			return true
		}
	}
	return false
}

func (m *Model) modelLabel(engineID, modelID string) string {
	if e, ok := m.engineByID(engineID); ok {
		for _, mo := range e.Models {
			if mo.ID == modelID && mo.Label != "" {
				return mo.Label
			}
		}
	}
	return modelID
}

func enginePickers(app *state.App, m *Model, engineSig, modelSig, effortSig *ui.Signal[string], prefix string, allowDefault bool) {
	engs := m.engines()
	engOpts := []string{}
	if allowDefault {
		engOpts = append(engOpts, "")
	}
	for _, e := range engs {
		engOpts = append(engOpts, e.ID)
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.End)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(150), s.Gap(4)).Children(func() {
			sel := ui.SelectNamed(engineSig, engOpts, func(v string) string {
				if v == "" {
					return i18n.T("routines.engineDefault")
				}
				return m.engineName(v)
			})
			sel.Style(s.Width(s.Fill), s.Height(34)).Key(prefix + "-engine").
				Label(func() string { return i18n.T("routines.engineField") })
		})
		eng := engineSig.Peek()
		if eng == "" {
			return
		}
		if e, ok := m.engineByID(eng); ok && len(e.Models) > 0 {
			opts := []string{""}
			for _, mo := range e.Models {
				opts = append(opts, mo.ID)
			}
			ui.Column().Style(s.Grow(1), s.MinWidth(150), s.Gap(4)).Children(func() {
				sel := ui.SelectNamed(modelSig, opts, func(v string) string {
					if v == "" {
						return i18n.T("routines.engineModelDefault")
					}
					return m.modelLabel(eng, v)
				})
				sel.Style(s.Width(s.Fill), s.Height(34)).Key(prefix + "-model").
					Label(func() string { return i18n.T("routines.modelField") })
			})
		}
		if e, ok := m.engineByID(eng); ok && len(e.EffortLevels) > 0 {
			opts := append([]string{""}, e.EffortLevels...)
			ui.Column().Style(s.Grow(1), s.MinWidth(120), s.Gap(4)).Children(func() {
				sel := ui.SelectNamed(effortSig, opts, func(v string) string {
					if v == "" {
						return i18n.T("routines.engineModelDefault")
					}
					return v
				})
				sel.Style(s.Width(s.Fill), s.Height(34)).Key(prefix + "-effort").
					Label(func() string { return i18n.T("routines.effortField") })
			})
		}
	})
}

var scheduleKinds = []struct{ id, key string }{
	{"weekdays", "routines.kindWeekdays"},
	{"daily", "routines.kindDaily"},
	{"weekly", "routines.kindWeekly"},
	{"monthly", "routines.kindMonthly"},
	{"interval", "routines.kindInterval"},
	{"custom", "routines.kindCustom"},
}

func scheduleEditor(app *state.App, m *Model) {
	ui.Dynamic(func() {
		kind := m.FormKind.Get()
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true)).Children(func() {
			for _, k := range scheduleKinds {
				item := k
				active := kind == item.id
				ui.Box().Style(
					s.Height(26), s.Padding(0, 10), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if active {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Inset
					}),
					s.BorderWidth(func() float32 {
						if active {
							return 0
						}
						return 1
					}),
					s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).OnClick(func() {
					m.FormKind.Set(item.id)
					if item.id != "custom" {
						m.setScheduleFromPick()
					}
				}).Key("routines-form-kind:" + item.id).Role(ui.RoleButton).
					Label(func() string { return i18n.T(item.key) }).Children(func() {
					ui.Text(func() string { return i18n.T(item.key) }).Style(
						s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if active {
								return app.Palette.Get().Paper
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
		switch kind {
		case "custom":
			rTextInput(app, m.FormSchedule, "routines-form-cron", i18n.T("routines.fieldSchedule"),
				"0 9 * * MON-FRI", nil, func() {
					m.PreviewSchedule(m.FormSchedule.Peek())
				})
			emptyNote(app, i18n.T("routines.cronHint"))
		case "interval":
			opts := append([]string(nil), intervalChoices...)
			if cur := m.FormInterval.Peek(); cur != "" {
				found := false
				for _, o := range opts {
					if o == cur {
						found = true
					}
				}
				if !found {
					opts = append([]string{cur}, opts...)
				}
			}
			sel := ui.SelectNamed(m.FormInterval, opts, func(v string) string { return intervalLabel(v) })
			sel.Style(s.Width(s.Fill), s.Height(34)).Key("routines-form-interval").
				Label(func() string { return i18n.T("routines.kindInterval") })
		default:
			if kind == "weekly" {
				ui.Dynamic(func() {
					mask := m.FormDays.Get()
					ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true)).Children(func() {
						for idx, day := range []int{1, 2, 3, 4, 5, 6, 0} {
							d := day
							code := dowCode(d)
							on := mask&(1<<d) != 0
							ui.Box().Style(
								s.Width(42), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
								s.Cursor(s.CursorPointer),
								s.Background(func() s.Color {
									if on {
										return app.Palette.Get().Accent
									}
									return app.Palette.Get().Inset
								}),
								s.BorderWidth(func() float32 {
									if on {
										return 0
									}
									return 1
								}),
								s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							).OnClick(func() {
								cur := m.FormDays.Peek()
								if cur&(1<<d) != 0 {
									if cur == (1 << d) {
										return
									}
									m.FormDays.Set(cur &^ (1 << d))
								} else {
									m.FormDays.Set(cur | (1 << d))
								}
								m.setScheduleFromPick()
							}).Key(fmt.Sprintf("routines-form-day:%d", idx)).Role(ui.RoleButton).
								Label(func() string { return i18n.T("routines.dow." + code) }).Children(func() {
								ui.Text(func() string { return i18n.T("routines.dow." + code) }).Style(
									s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
									s.TextColor(func() s.Color {
										if on {
											return app.Palette.Get().Paper
										}
										return app.Palette.Get().Muted
									}),
								)
							})
						}
					})
				})
			}
			if kind == "monthly" {
				dayOpts := make([]string, 0, 31)
				for d := 1; d <= 31; d++ {
					dayOpts = append(dayOpts, fmt.Sprint(d))
				}
				sel := ui.SelectNamed(m.FormDay, dayOpts, func(v string) string {
					return fillT("routines.onDay", "day", v)
				})
				sel.Style(s.Width(s.Fill), s.Height(34)).Key("routines-form-month-day").
					Label(func() string { return i18n.T("routines.dayOfMonth") })
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
				ui.Column().Style(s.Width(140), s.Gap(4)).Children(func() {
					fieldLabel(app, i18n.T("routines.time"))
					rTextInput(app, m.FormTime, "routines-form-time", i18n.T("routines.time"), "09:00", nil, func() {
						m.setScheduleFromPick()
					})
				})
			})
		}
	})
	ui.Dynamic(func() {
		if m.FormMode.Get() != "schedule" {
			return
		}
		if e := m.PreviewErr.Get(); e != "" {
			errorLine(app, e)
			return
		}
		p := m.Preview.Get()
		runs := previewRunsText(p.Runs, p.TimeZone)
		if runs == "" {
			return
		}
		key := "routines.nextPreview"
		if editID := m.ComposerEdit.Get(); editID != "" {
			if a, ok := m.routineByID(editID); ok && !a.Enabled {
				key = "routines.nextPreviewPaused"
			}
		}
		ui.Text(fillT(key, "runs", runs)).Style(
			s.FontSize(typeScale(app).Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if p.TimeZone != "" {
			ui.Text(fillT("routines.zone", "computer", p.Computer, "zone", p.TimeZone)).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}

func tasksInRepo(app *state.App, repo string) []struct{ ID, Label, Title string } {
	var out []struct{ ID, Label, Title string }
	for _, t := range app.Tasks.Peek() {
		if t.Deleting || t.Repo != repo {
			continue
		}
		out = append(out, struct{ ID, Label, Title string }{t.ID, t.Label, t.Title})
	}
	return out
}

func engineDialog(app *state.App, m *Model) {
	ui.Dialog(m.EnginePickOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("routines.changeEngineTitle") })
		panel.Style(
			s.Width(480), s.MaxWidth(s.Percent(94)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("routines.changeEngineTitle") }).Style(
				s.FontSize(typeScale(app).Display), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			closeDialogButton(app, "routines-pick-close", func() { m.EnginePickOpen.Set(false) })
		})
		ui.Dynamic(func() {
			_ = m.Engines.Get()
			_ = m.PickEngine.Get()
			_ = m.PickModel.Get()
			_ = m.PickEffort.Get()
			enginePickers(app, m, m.PickEngine, m.PickModel, m.PickEffort, "routines-pick", false)
		})
		ui.Dynamic(func() {
			if e := m.PickErr.Get(); e != "" {
				errorLine(app, e)
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(10), s.Align(s.Center)).Children(func() {
			linkButton(app, "routines-pick-cancel", i18n.Peek("routines.cancel"), func() { m.EnginePickOpen.Set(false) }, app.Palette.Get().Muted)
			pill(app, "routines-pick-save", func() string { return i18n.T("routines.save") }, true, func() bool {
				return m.BusyKey("engine:"+m.Selected.Get()) || m.PickEngine.Get() == ""
			}, m.SaveEngineFromPicker)
		})
	})
}
