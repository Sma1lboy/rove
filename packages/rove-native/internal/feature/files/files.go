package files

import (
	"github.com/egoist/mygo"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "compare",
		Title: func() string { return i18n.Peek("files.compare.title") },
		Icon:  "file",
		View:  compareView,
	})
	r.SetFileOpener(func(app *state.App, taskID, rel string) {
		m := modelFor(app)
		m.reg = r
		m.openFile(m.session(taskID), rel)
		app.RightPanel.Set("files")
	})
	r.AddPanel(feature.Panel{
		ID:    "files",
		Title: func() string { return i18n.T("files.panelTitle") },
		Icon:  "folder",
		View:  viewFiles,
		Wide:  filesWide,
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
	r.AddCommand(feature.Command{
		ID:       "files.quickOpen",
		Title:    func() string { return i18n.T("files.quickOpenTitle") },
		Keywords: "open file quick",
		Bindings: []string{"files.quickOpen"},
		Run:      func(app *state.App) { requestQuick(app, wantQuickOpen) },
	})
	r.AddCommand(feature.Command{
		ID:       "files.searchText",
		Title:    func() string { return i18n.T("files.searchLabel") },
		Keywords: "search grep text",
		Bindings: []string{"files.searchText"},
		Run:      func(app *state.App) { requestQuick(app, wantSearch) },
	})
	registerComposerBridge(r)
	r.AddSessionBanner(feature.SessionBanner{ID: "files.attempts", View: AttemptsStrip})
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

func filesWide(app *state.App) bool {
	titleTick.Get()
	id := app.Selected.Get()
	s := modelFor(app).sessions[id]
	return s != nil && s.opened != ""
}

func viewFiles(app *state.App, r *feature.Registry) {
	lastApp = app
	m := modelFor(app)
	m.reg = r
	view(app, m, panelFiles)
}

func viewChanges(app *state.App, r *feature.Registry) {
	lastApp = app
	m := modelFor(app)
	m.reg = r
	view(app, m, panelChanges)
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
	ui.Watch(theme.Mono, func(_, _ string) { m.prefsChanged() })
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
				ui.DynamicOn(func() string { return i18n.T("files.noSession") }, func(msg string) {
					kit.Empty(app, kit.EmptyProps{Message: msg})
				})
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
	quickDialog(app, m, sess)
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
			ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Align(s.Stretch)).Children(func() {
				ui.Column().Style(
					s.Width(s.Percent(34)), s.MinWidth(140), s.MinHeight(0),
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
	ui.Column().Style(
		s.Width(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Opacity(func() float32 {
			if app.Conn.Get().Status != state.Open {
				return 0.5
			}
			return 1
		}),
	).Children(func() {
		input := searchHead(app, m, sess)
		focusSearch := func() {
			if input.Valid() {
				input.Focus()
				input.SetTextSelection(0, len([]rune(sess.query.Peek())))
			}
		}
		keys.SetFocusTarget(app, keys.SurfaceFiles, focusSearch)
		ui.Watch(func() int { sess.rev.Get(); return sess.find.want }, func(want, _ int) {
			sess.find.want = wantNothing
			switch want {
			case wantSearch:
				focusSearch()
			case wantQuickOpen:
				m.openQuick(sess, false)
			}
		})
		ui.Show(func() bool { sess.rev.Get(); return sess.fileNotice != "" }, func() {
			m.fileNoticeRow(app, sess)
		}, func() {})
		ui.Show(func() bool { return sess.query.Get() != "" }, func() {
			searchList(app, m, sess)
		}, func() {
			filesChangesStrip(app, m, sess)
			portsStrip(app, sess)
			if m.reg != nil {
				for _, sec := range m.reg.FilesSections() {
					sec.View(app, sess.id)
				}
			}
			backgroundView(app, m, sess)
			filesHead(app, m, sess)
			ui.Show(func() bool { sess.rev.Get(); return sess.treeOpen }, func() {
				ui.Show(func() bool { sess.rev.Get(); return m.folderGone(sess) }, func() {
					folderGoneView(app, m, sess)
				}, func() {
					treeView(app, m, sess, focusSearch)
				})
			}, func() {})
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
