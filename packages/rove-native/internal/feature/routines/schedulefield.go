package routines

import (
	"fmt"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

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
				chipPill(app, "routines-form-kind:"+item.id, func() string { return i18n.T(item.key) }, active, func() {
					m.FormKind.Set(item.id)
					if item.id != "custom" {
						m.setScheduleFromPick()
					}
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
							chipPill(app, fmt.Sprintf("routines-form-day:%d", idx), func() string { return i18n.T("routines.dow." + code) }, on, func() {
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
			s.FontSize(kit.Type(app).Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if p.TimeZone != "" {
			ui.Text(fillT("routines.zone", "computer", p.Computer, "zone", p.TimeZone)).Style(
				s.FontSize(kit.Type(app).Meta), s.Wrap(true),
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
