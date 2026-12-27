package routines

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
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
				s.FontSize(kit.Type(app).Display), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.CloseButton(app, "routines-form-close", m.CloseComposer)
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
					ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
						fieldLabel(app, i18n.T("routines.fieldRepo"))
						ui.Text("↑/↓").Style(s.FontSize(kit.Type(app).Meta), s.TextColor(app.Palette.Get().Subtle))
					})
					picks := make([]kit.Pick, len(opts))
					for i, value := range opts {
						label := repoLabel(m, value)
						if value == "" {
							label = i18n.Peek("routines.noProject")
						}
						picks[i] = kit.Pick{Value: value, Label: kit.Fixed(label)}
					}
					kit.Chips(app, kit.ChipsProps{
						Key: "routines-form-repo", Label: kit.Fixed(i18n.Peek("routines.fieldRepo")), Value: m.FormRepo.Get, Picks: picks, UpDown: true,
						OnPick: func(value string) {
							if value == m.FormRepo.Peek() {
								return
							}
							m.repoTouched = true
							m.FormRepo.Set(value)
							m.FormTargetTask.Set("")
							m.clearFormError()
						},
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
					kit.SegmentedFill(app, "routines-form-mode", m.FormMode.Get(), []kit.Pick{
						{Value: "schedule", Label: func() string { return i18n.T("routines.triggerSchedule") }},
						{Value: "event", Label: func() string { return i18n.T("routines.triggerEvent") }},
					}, func(id string) {
						m.FormMode.Set(id)
						m.FormErr.Set("")
						if id == "schedule" {
							m.PreviewSchedule(m.FormSchedule.Peek())
						} else if m.FormEventKind.Peek() == "" {
							m.FormEventKind.Set("ci_failed")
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
			kit.Button(app, kit.ButtonProps{Key: "routines-form-cancel", Label: kit.Fixed(i18n.Peek("routines.cancel")), Height: 32, OnClick: m.CancelComposer})
			kit.Button(app, kit.ButtonProps{Key: "routines-form-submit", Label: func() string {
				if m.ComposerEdit.Get() != "" {
					return i18n.T("routines.save")
				}
				return i18n.T("routines.create")
			}, Tone: kit.Primary, Height: 32, Disabled: func() bool {
				return m.BusyKey("composer")
			}, OnClick: m.SubmitComposer})
		})
	})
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
