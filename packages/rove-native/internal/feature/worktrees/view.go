package worktrees

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"rove-native/internal/kit"
	"time"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

const pageMaxWidth = 76 * 16

var pendingWidths = []float32{60, 40, 50}

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "worktrees",
		Title: func() string { return i18n.Peek("worktrees.title") },
		Icon:  "git-pull-request",
		View:  View,
	})
	r.AddSidebar("worktrees.legacy", legacyMount)
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	mounted := false
	ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(status, _ state.ConnStatus) {
		if !mounted {
			mounted = true
			m.stale.Set(m.listed.Peek() && !m.fresh())
		}
		if status == state.Open {
			m.load(app, false)
		}
	})
	cursorRow := func(do func(Row)) func() {
		return func() {
			if rows := m.rows(); len(rows) > 0 {
				do(rows[m.at()])
			}
		}
	}
	move := func(delta int) func() {
		return func() { m.cursor.Set(max(0, min(m.at()+delta, len(m.rows())-1))) }
	}
	ui.Shortcut(0, ui.KeyDown, move(1))
	ui.Shortcut(0, ui.KeyUp, move(-1))
	ui.Shortcut(0, ui.KeyJ, move(1))
	ui.Shortcut(0, ui.KeyK, move(-1))
	ui.Shortcut(0, ui.KeyD, cursorRow(m.requestDelete))
	ui.Shortcut(0, ui.KeyL, cursorRow(func(row Row) { requestLand(app, m, row) }))
	ui.Shortcut(0, ui.KeyEscape, func() { app.Page.Set("") })
	page(app, m)
	deleteDialog(app, m)
}

func requestLand(app *state.App, m *Model, row Row) {
	if row.TaskID == "" {
		m.toast(i18n.Peek("worktrees.land.noTask"), "error")
		return
	}
	landflow.Open(app, landflow.Target{
		TaskID:   row.TaskID,
		Branch:   row.Branch,
		OnLanded: func() { m.load(app, true) },
	})
}

func muted(app *state.App) s.Attr {
	return s.TextColor(func() s.Color { return app.Palette.Get().Muted })
}

func page(app *state.App, m *Model) {
	sz := kit.Type(app)
	rowEls := map[int]ui.Element{}
	ui.Watch(m.cursor.Get, func(at, _ int) {
		if el, ok := rowEls[at]; ok {
			el.ScrollIntoView(ui.ScrollIntoViewOptions{})
		}
	})
	ui.ScrollView().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(24, 24, 16, 24), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(pageMaxWidth), s.Gap(12)).Children(func() {
				ui.Row().Style(s.MinHeight(32), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("worktrees.title") }).Style(
						s.FontSize(sz.Display), s.FontWeight(s.Semibold),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
				ui.Dynamic(func() {
					clear(rowEls)
					listBody(app, m, rowEls)
				})
			})
		})
	})
}

func listBody(app *state.App, m *Model, rowEls map[int]ui.Element) {
	sz := kit.Type(app)
	listed, loadErr := m.listed.Get(), m.loadErr.Get()
	if loadErr != "" {
		ui.Row().Style(s.Width(s.Fill), s.Padding(12, 0), s.Gap(12), s.Align(s.Center), s.Wrap(true)).Children(func() {
			errorLine(app, func() string { return tf("worktrees.loadFailed", "message", loadErr) })
			kit.Button(app, kit.ButtonProps{Key: "worktrees-retry", Label: label("worktrees.retry"), OnClick: func() { m.load(app, true) }})
		})
	}
	if !listed {
		if loadErr == "" {
			pending(app)
		}
		return
	}
	projects := m.visible()
	if len(projects) == 0 {
		ui.Column().Style(s.Width(s.Fill), s.Padding(40, 0), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return i18n.T("worktrees.noProjects") }).Style(s.FontSize(sz.Body), muted(app))
		})
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(16), s.Opacity(func() float32 {
		if m.stale.Get() {
			return 0.5
		}
		return 1
	})).Children(func() {
		index := 0
		for _, project := range projects {
			ui.Column().Key("worktrees-project:" + project.Repo).Style(s.Width(s.Fill)).Children(func() {
				ui.Text(project.Repo).Selectable().Style(
					s.Width(s.Fill), s.Padding(0, 8, 4, 8), s.SingleLine(true),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), muted(app),
				)
				if len(project.Worktrees) == 0 {
					ui.Text(func() string { return i18n.T("worktrees.noWorktrees") }).Style(
						s.Padding(0, 8), s.FontSize(sz.Meta), muted(app),
					)
				}
				for _, row := range project.Worktrees {
					rowEls[index] = rowView(app, m, row, index)
					index++
				}
			})
		}
	})
}

func pending(app *state.App) {
	// The loop rests at full opacity when the system asks for less motion.
	pulse := ui.Loop(time.Second*2, ui.Bounce(ui.EaseInOut))
	ui.Column().Key("worktrees-pending").Label(func() string { return i18n.T("worktrees.loading") }).
		Style(s.Width(s.Fill)).Children(func() {
		for i := range 6 {
			ui.Row().Style(s.Width(s.Fill), s.Height(44), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(s.Percent(pendingWidths[i%len(pendingWidths)])), s.Height(12), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Hover }),
					s.Opacity(func() float32 { return 0.5 + 0.5*pulse.Get() }),
				)
			})
		}
	})
}
