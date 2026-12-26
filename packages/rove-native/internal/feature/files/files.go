package files

import (
	"github.com/egoist/mygo"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "compare",
		Title: func() string { return i18n.Peek("compare.title") },
		Icon:  "file",
		View:  compareView,
	})
	r.AddPanel(feature.Panel{
		ID:    "files",
		Title: func() string { return i18n.T("files.panelTitle") },
		Icon:  "folder",
		View:  viewFiles,
	})
	r.AddPanel(feature.Panel{
		ID:    "changes",
		Title: changesPanelTitle,
		Icon:  "file",
		View:  viewChanges,
	})
	r.AddCommand(feature.Command{
		ID:       "panel.files",
		Title:    func() string { return i18n.T("files.cmdFiles") },
		Keywords: "files tree panel",
		Bindings: []string{"workspace.filesToggle"},
		Live:     func(app *state.App) bool { return app.Selected.Peek() != "" },
		Run:      togglePanel("files"),
	})
	r.AddCommand(feature.Command{
		ID:       "panel.changes",
		Title:    func() string { return i18n.T("files.cmdChanges") },
		Keywords: "changes diff panel",
		Run:      togglePanel("changes"),
	})
	registerComposerBridge(r)
}

func changesPanelTitle() string {
	titleTick.Get()
	modelsMu.Lock()
	app := lastApp
	var m *Model
	if app != nil {
		m = models[app]
	}
	modelsMu.Unlock()
	if m == nil || m.taskID == "" {
		return i18n.T("files.scopeWorking")
	}
	s := m.sessions[m.taskID]
	if s == nil {
		return i18n.T("files.scopeWorking")
	}
	return scopeName(s)
}

func togglePanel(id string) func(*state.App) {
	return func(app *state.App) {
		if app.RightPanel.Peek() == id {
			app.RightPanel.Set("")
		} else {
			app.RightPanel.Set(id)
		}
	}
}

func viewFiles(app *state.App, _ *feature.Registry) {
	lastApp = app
	view(app, modelFor(app), panelFiles)
}

func viewChanges(app *state.App, _ *feature.Registry) {
	lastApp = app
	view(app, modelFor(app), panelChanges)
}

func view(app *state.App, m *Model, kind panelKind) {
	m.views.Attach(mygo.CurrentWindow(), nil)
	c := ui.Current()
	if c != nil {
		m.ctx = c
		app.Attach(c)
	}
	ui.OnCleanup(func() { m.panelClosed(c) })
	ui.Watch(app.Selected.Get, func(id, _ string) { m.focus(id, kind) })
	if c != nil {
		ui.Watch(c.WindowHidden().Get, func(hidden, _ bool) { m.windowShown(hidden) })
	}
	ui.Watch(app.Palettes.Get, func(p theme.Palettes, _ theme.Palettes) { m.setPalettes(p) })
	ui.Watch(app.Prefs.Get, func(_, _ state.Prefs) { m.prefsChanged() })
	ui.WatchFunc(func() string { return taskStamp(app) }, func(stamp, prev string) {
		if stamp != "" && stamp != prev {
			m.touched()
		}
	}, nil)
	ui.DynamicOn(app.Selected.Get, func(id string) {
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			if id == "" {
				placeholderLine(app, func() string { return i18n.T("files.noSession") })
				return
			}
			sess := m.session(id)
			if kind == panelFiles {
				filesBody(app, m, sess)
			} else {
				changesBody(app, m, sess)
			}
		})
	})
}

func filesBody(app *state.App, m *Model, sess *session) {
	ui.Watch(sess.query.Get, func(q, _ string) {
		if !sess.nameMode {
			m.queryChanged(sess, q)
		}
	})
	ui.Watch(sess.nameQuery.Get, func(q, _ string) { m.nameQueryChanged(sess, q) })
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(6, 4, 6, 2),
	).Children(func() {
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.opened == ""
		}, func() {
			filesTreeColumn(app, m, sess)
		}, func() {
			ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(
					s.Width(s.Percent(44)), s.MinWidth(140), s.MinHeight(0),
					s.Padding(0, 5, 0, 0),
					s.BorderWidth(0, 1, 0, 0),
					s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
				).Children(func() {
					filesTreeColumn(app, m, sess)
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.MinHeight(0)).Children(func() {
					contentView(app, m, sess)
				})
			})
		})
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.opened == ""
		}, func() {
			checksView(app, m, sess)
		}, func() {})
	})
}

func (m *Model) fileNoticeRow(app *state.App, sess *session) ui.Element {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	row := ui.Row().Style(
		s.Width(s.Fill), s.Padding(2, 8), s.Gap(8), s.Align(s.Center),
	)
	row.Children(func() {
		ui.Text(func() string {
			sess.rev.Get()
			return sess.fileNotice
		}).Style(
			s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true),
			s.TextColor(func() s.Color {
				sess.rev.Get()
				if sess.fileNoticeErr {
					return errorInk(app)
				}
				return app.Palette.Get().Subtle
			}),
		)
		ui.ButtonBase().Key("files-notice-close").Role(ui.RoleButton).
			Label(func() string { return i18n.T("files.noticeClose") }).
			OnHover(hover.Set).
			OnClick(func() { sess.fileNotice = ""; m.bump(sess) }).
			Style(s.Width(22), s.Height(22), s.Radius(6), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer)).
			Children(func() {
				fileIcon("close").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color {
					if hover.Get() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Subtle
				}))
			})
	})
	return row
}

func splitPath(p string) (name, dir string) {
	for i := len(p) - 1; i >= 0; i-- {
		if p[i] == '/' {
			return p[i+1:], p[:i]
		}
	}
	return p, ""
}

func disclosure(app *state.App, expanded func() bool) ui.Element {
	box := ui.Box().Style(s.Width(14), s.Height(14), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true))
	box.Children(func() {
		ui.Show(expanded, func() {
			fileIcon("chevron-down").Style(
				s.Width(10), s.Height(10),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {
			fileIcon("chevron-down").Style(
				s.Width(10), s.Height(10), s.Rotate(-90),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
	return box
}
