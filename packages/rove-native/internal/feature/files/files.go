package files

import (
	"github.com/egoist/mygo"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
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

func filesTreeColumn(app *state.App, m *Model, sess *session) {
	var input ui.Element
	ui.Column().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 8, 0)).Children(func() {
			ui.DynamicOn(func() string {
				sess.rev.Get()
				if sess.nameMode {
					return "name"
				}
				return "content"
			}, func(kind string) {
				if kind == "name" {
					searchField(app, sess.nameQuery, "files-name-search", "files.searchNameLabel", "files.searchNamePlaceholder",
						func(bool) {}, func() bool { return false }).Ref(&input)
					return
				}
				searchField(app, sess.query, "files-search", "files.searchLabel", "files.searchPlaceholder",
					func(focused bool) { m.searchFocus(sess, focused) },
					func() bool {
						if sess.searchOpen {
							sess.searchOpen = false
							m.bump(sess)
							return true
						}
						return false
					}).Ref(&input)
			})
		})
		focusSearch := func() {
			if input.Valid() {
				input.Focus()
			}
		}
		keys.SetFocusTarget(app, keys.SurfaceFiles, focusSearch)
		ui.Show(func() bool { sess.rev.Get(); return sess.fileNotice != "" }, func() {
			m.fileNoticeRow(app, sess)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.nameMode
		}, func() {
			nameSearchList(app, m, sess)
		}, func() {
			ui.Show(func() bool {
				sess.rev.Get()
				return sess.query.Get() != "" || (sess.searchOpen && len(sess.recent) > 0)
			}, func() {
				searchList(app, m, sess)
			}, func() {
				filesChangesStrip(app, m, sess)
				filesHead(app, m, sess, focusSearch)
				ui.Show(func() bool { sess.rev.Get(); return sess.treeOpen }, func() {
					treeView(app, m, sess, focusSearch)
				}, func() {})
			})
		})
	})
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
