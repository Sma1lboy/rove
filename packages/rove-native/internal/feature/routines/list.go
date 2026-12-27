package routines

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

func listPane(app *state.App, m *Model) {
	ui.Column().Style(s.Grow(2), s.MinWidth(260), s.Height(s.Fill), s.MinHeight(0), s.Gap(10)).Children(func() {
		ui.Dynamic(func() {
			kit.SegmentedFill(app, "routines-filter", strconv.Itoa(m.Filter.Get()), []kit.Pick{
				{Value: "0", Label: func() string { return i18n.T("routines.filterAll") }},
				{Value: "1", Label: func() string { return i18n.T("routines.filterSchedule") }},
				{Value: "2", Label: func() string { return i18n.T("routines.filterEvent") }},
			}, func(v string) {
				n, _ := strconv.Atoi(v)
				m.SetFilter(n)
			})
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(0, 0, 12, 0)).Children(func() {
				ui.Dynamic(func() {
					_ = m.Loaded.Get()
					_ = m.LoadErr.Get()
					_ = m.List.Get()
					_ = m.Filter.Get()
					_ = m.Engines.Get()
					_ = app.Tasks.Get()
					if err := m.LoadErr.Get(); err != "" {
						errorLine(app, fillT("routines.loadFailed", "message", err))
						kit.Link(app, "routines-retry", kit.Fixed(i18n.T("routines.retry")), m.Refresh)
						return
					}
					if !m.Loaded.Get() {
						emptyNote(app, i18n.T("routines.loading"))
						return
					}
					rep := m.List.Get()
					if len(rep.Automations) == 0 {
						emptyNote(app, i18n.T("routines.empty"))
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
								s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
							ui.Text(fmt.Sprint(len(sec.Rows))).Style(
								s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						})
						for _, a := range sec.Rows {
							routineRow(app, m, rep, a, now)
						}
					}
				})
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
		timing := i18n.T("routines.timingPaused")
		if a.Enabled {
			if a.NextRunAt != "" {
				timing = whenText(now, a.NextRunAt)
			} else {
				timing = i18n.T("routines.eventBadge")
			}
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(a.Name).Style(
				s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if !a.Enabled {
						return p.Muted
					}
					return p.Ink
				}),
			)
			ui.Text(timing).Style(
				s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			routineDots(app, RoutineLook(last, a.Enabled))
		})
		sub := []string{repoLabel(m, a.Repo), m.triggerSub(a)}
		if _, short, ok := routineEngineText(a, m.engineName, i18n.T("routines.engineDefault")); ok && short != "" {
			sub = append(sub, short)
		}
		ui.Text(strings.Join(sub, " · ")).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		if failure, ok := rep.LastFailure[a.ID]; ok && RoutineNeedsYou(rep, a.ID) {
			summary, _ := runErrorText(failure.Reason)
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text(fillT("routines.failedAt", "when", whenText(now, failure.At))).Style(
					s.FontSize(kit.Type(app).Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
				ui.Text(summary).Style(
					s.FontSize(kit.Type(app).Meta), s.Grow(1), s.SingleLine(true),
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
