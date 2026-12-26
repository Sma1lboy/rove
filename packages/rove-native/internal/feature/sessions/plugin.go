package sessions

import (
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddSidebar("sessions", View)
	r.AddPanel(feature.Panel{
		ID:    "session-info",
		Title: func() string { return i18n.T("sessions.panelTitle") },
		Icon:  "layout-sidebar-right",
		View:  PanelView,
	})
	r.AddCommand(feature.Command{
		ID:       "session.previous",
		Title:    func() string { return i18n.T("sessions.cmdPrev") },
		Keywords: "prev session",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketLeft},
		Run:      func(app *state.App) { Step(app, -1) },
	})
	r.AddCommand(feature.Command{
		ID:       "session.next",
		Title:    func() string { return i18n.T("sessions.cmdNext") },
		Keywords: "next session",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketRight},
		Run:      func(app *state.App) { Step(app, 1) },
	})
	r.AddCommand(feature.Command{
		ID:       "panel.session-info",
		Title:    func() string { return i18n.T("sessions.cmdShowPanel") },
		Keywords: "panel info",
		Run: func(app *state.App) {
			if app.RightPanel.Peek() == "session-info" {
				app.RightPanel.Set("")
			} else {
				app.RightPanel.Set("session-info")
			}
		},
	})
}

func Step(app *state.App, delta int) {
	items := Build(app.Tasks.Peek(), metaFromTasks(app.Tasks.Peek()), nil)
	ids := make([]string, 0, len(items))
	for _, it := range items {
		if it.Kind == KindTask {
			ids = append(ids, it.ID)
		}
	}
	if len(ids) == 0 {
		return
	}
	idx := slices.Index(ids, app.Selected.Peek())
	if idx < 0 {
		if delta < 0 {
			idx = 0
		} else {
			idx = len(ids) - 1
		}
	} else {
		idx = (idx + delta + len(ids)) % len(ids)
	}
	app.Select(ids[idx])
}

func PanelView(app *state.App, _ *feature.Registry) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12), s.Gap(10)).Children(func() {
		ui.Show(func() bool {
			_, ok := app.SelectedTask()
			return ok
		}, func() {
			field := func(labelKey string, value func() string) {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
					ui.Text(func() string { return i18n.T(labelKey) }).Style(
						s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Text(value).Style(
						s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			}
			field("sessions.panelBranch", func() string {
				if t, ok := app.SelectedTask(); ok && t.Branch != "" {
					return t.Branch
				}
				return "—"
			})
			field("sessions.panelRepo", func() string {
				if t, ok := app.SelectedTask(); ok && t.Repo != "" {
					return t.Repo
				}
				return "—"
			})
			field("sessions.panelStatus", func() string {
				if t, ok := app.SelectedTask(); ok {
					return statusLabel(LookOf(t))
				}
				return ""
			})
			field("sessions.panelID", func() string {
				if t, ok := app.SelectedTask(); ok {
					return t.ID
				}
				return ""
			})
		}, func() {
			ui.Text(func() string { return i18n.T("sessions.panelEmpty") }).Style(
				s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}

func statusLabel(look Look) string {
	switch look {
	case LookWorking:
		return i18n.T("sessions.statusWorking")
	case LookWaiting:
		return i18n.T("sessions.statusWaiting")
	case LookPaused:
		return i18n.T("sessions.statusPaused")
	case LookError:
		return i18n.T("sessions.statusError")
	case LookDone:
		return i18n.T("sessions.statusDone")
	default:
		return i18n.T("sessions.statusIdle")
	}
}
