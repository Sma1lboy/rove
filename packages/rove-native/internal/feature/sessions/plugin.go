package sessions

import (
	"slices"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	registerComposerBridge(r)
	r.AddSidebar("sessions", View)
	r.AddPage(feature.Page{
		ID:    "sessions",
		Title: func() string { return i18n.T("sessions.listLabel") },
		Icon:  "message",
		View:  projectView,
	})
	selected := func(id, key string, run func(app *state.App, taskID string)) {
		r.AddCommand(feature.Command{
			ID: id, Title: func() string { return i18n.T("sessions." + key) }, Bindings: []string{id},
			Run: func(app *state.App) {
				if task := app.Selected.Peek(); task != "" {
					run(app, task)
				}
			},
		})
	}
	selected("task.openEditor", "openEditor", openEditor)
	selected("files.syncBase", "syncBase", syncBase)
	selected("files.fixChecks", "fixChecks", fixChecks)
	registerRailCommands(r)
	r.AddCommand(feature.Command{
		ID:       "session.previous",
		Title:    func() string { return i18n.T("sessions.cmdPrev") },
		Keywords: "prev session",
		Bindings: []string{"task.previous"},
		Run:      func(app *state.App) { Step(app, -1) },
	})
	r.AddCommand(feature.Command{
		ID:       "session.next",
		Title:    func() string { return i18n.T("sessions.cmdNext") },
		Keywords: "next session",
		Run:      func(app *state.App) { Step(app, 1) },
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
