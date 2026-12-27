package routines

import (
	"fmt"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

var models = map[*state.App]*Model{}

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
		m.Refresh()
		if id := m.Selected.Peek(); id != "" {
			m.RefreshRuns(id)
		}
		m.StartPoll()
	}
	ui.AfterFrame(func() { m.focusAsked() })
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
						s.FontSize(kit.Type(app).Meta), s.Padding(6, 24), s.Wrap(true),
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
	ui.Shortcut(0, ui.KeyQ, func() {
		if !blocked() && !m.app.PaletteOpen.Peek() && !m.app.HelpOpen.Peek() {
			m.app.Page.Set("")
		}
	})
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
		s.Width(s.Fill), s.Padding(24, 24, 12, 24), s.Gap(12), s.Align(s.Start),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ui.Row().Style(s.Height(32), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18n.T("routines.title") }).Style(
					s.FontSize(kit.Type(app).Display), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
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
					s.FontSize(kit.Type(app).Body), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
		kit.Button(app, kit.ButtonProps{Key: "routines-new", Icon: "add", Height: 32, Label: func() string { return i18n.T("routines.newRoutine") }, Tone: kit.Primary, OnClick: m.OpenCreate})
	})
}

// focusAsked selects the routine another page asked for, once the list is read.
func (m *Model) focusAsked() {
	id := m.app.PageArg.Peek()
	if id == "" || m.app.Page.Peek() != "routines" || !m.Loaded.Peek() {
		return
	}
	if _, ok := m.routineByID(id); ok {
		m.SetFilter(0)
		m.Select(id)
	}
	m.app.PageArg.Set("")
}
