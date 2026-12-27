package files

import (
	"fmt"
	"strings"

	"github.com/egoist/mygo"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/markdown"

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
			ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Align(s.Stretch)).Children(func() {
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
				if m.reg != nil {
					for _, sec := range m.reg.FilesSections() {
						section := sec
						ui.Show(func() bool {
							sess.rev.Get()
							return sess.query.Peek() == "" && !(sess.searchOpen && len(sess.recent) > 0)
						}, func() {
							section.View(app, sess.id)
						}, func() {})
					}
				}
				filesChangesStrip(app, m, sess)
				filesHead(app, m, sess, focusSearch)
				ui.Show(func() bool { sess.rev.Get(); return sess.treeOpen }, func() {
					treeView(app, m, sess, focusSearch)
				}, func() {})
			})
		})
	})
}

func filesHead(app *state.App, m *Model, sess *session, focusSearch func()) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(28), s.Width(s.Fill), s.Padding(0, 7, 0, 0), s.Align(s.Center),
	).Children(func() {
		btn := ui.ButtonBase().
			Key("files-all").
			Role(ui.RoleButton).
			Label(func() string { return i18n.T("files.all") }).
			Expanded(func() bool { sess.rev.Get(); return sess.treeOpen }).
			OnHover(hovered.Set).
			OnClick(func() { m.toggleTreeOpen(sess) }).
			Style(
				s.Grow(1), s.Height(28), s.Radius(8), s.Padding(0, 0, 0, 6), s.Gap(8),
				s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
			)
		btn.Children(func() {
			disclosure(app, func() bool { sess.rev.Get(); return sess.treeOpen })
			ui.Text(func() string { return i18n.T("files.all") }).Style(
				s.FontSize(sz.Meta), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		})
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.treeOpen && len(sess.expanded) > 0
		}, func() {
			iconButton(app, "fold", "files.foldAll", "files-fold-all", func() { m.foldTree(sess) })
		}, func() {})
		iconButton(app, "refresh", "files.refresh", "files-refresh", func() {
			m.loadTree(sess, true)
			m.ensureDiffFiles(sess)
		})
		iconButton(app, "file-search", "files.searchLabel", "files-search-open", focusSearch)
	})
}

func treeView(app *state.App, m *Model, sess *session, focusSearch func()) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.filesState == loadReady && sess.filesErr != ""
		}, func() {
			errorRow(app, func() string {
				sess.rev.Get()
				return couldNotRead(app, sess.filesErr)
			}, func() { m.loadTree(sess, true) }, "files-tree-retry", 12, 7, 12, 30, true)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return sess.filesState == loadFailed }, func() {
			errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.filesErr) },
				func() { m.loadTree(sess, true) }, "files-tree-retry", 12, 7, 12, 30, true)
		}, func() {
			ui.Show(func() bool {
				sess.rev.Get()
				return sess.filesState == loadReady && len(sess.index[""]) == 0
			}, func() {
				hintRow(app, func() string { return i18n.T("files.emptyTree") })
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return sess.filesState == loadReady }, func() {
					ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
						treeList(app, m, sess, focusSearch)
						ui.Show(func() bool { sess.rev.Get(); return sess.filesTrunc }, func() {
							hintRow(app, func() string {
								sess.rev.Get()
								return fmt.Sprintf(i18n.T("files.truncated"), len(sess.files))
							})
						}, func() {})
					})
				}, func() {
					pendingRows(app, 8, 24, 0, 7, 0, 30)
				})
			})
		})
	})
}

func treeList(app *state.App, m *Model, sess *session, focusSearch func()) {
	var box ui.Element
	var list *ui.ListElement[treeRow, string]
	list = ui.List(func() []treeRow {
		sess.rev.Get()
		return flattenTree(sess.index, sess.expanded, sess.fileStates)
	}, func(r treeRow) string { return r.path }, func(r treeRow, _ ui.ListRow) {
		treeRowView(app, m, sess, r, func() {
			if box.Valid() {
				box.Focus()
			}
		})
	}).RowHeight(24).Overscan(8).
		Label(func() string { return i18n.T("files.treeLabel") }).
		Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).
		Focusable().
		Ref(&box).
		OnKey(func(k ui.KeyEvent) bool { return m.treeKey(sess, k, list, focusSearch) }).
		Children(func() {
			list.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		})
}

func (m *Model) treeKey(sess *session, k ui.KeyEvent, list *ui.ListElement[treeRow, string], focusSearch func()) bool {
	if k.Mods != 0 && k.Mods&ui.Shift == 0 {
		return false
	}
	rows := flattenTree(sess.index, sess.expanded, sess.fileStates)
	if len(rows) == 0 {
		return false
	}
	at := -1
	for i, r := range rows {
		if r.path == sess.treeSel {
			at = i
			break
		}
	}
	selectAt := func(i int) {
		if i < 0 {
			i = 0
		}
		if i >= len(rows) {
			i = len(rows) - 1
		}
		sess.treeSel = rows[i].path
		m.bump(sess)
		if list != nil {
			list.ScrollTo(i, s.Start)
		}
	}
	var row *treeRow
	if at >= 0 {
		row = &rows[at]
	}
	switch k.Key {
	case ui.KeyDown, ui.KeyJ:
		selectAt(at + 1)
		return true
	case ui.KeyUp, ui.KeyK:
		selectAt(at - 1)
		return true
	case ui.KeyRight, ui.KeyL:
		if row != nil && row.dir {
			if !sess.expanded[row.path] {
				sess.expanded[row.path] = true
				m.bump(sess)
			} else {
				selectAt(at + 1)
			}
		}
		return true
	case ui.KeyLeft, ui.KeyH:
		if row == nil {
			return true
		}
		if row.dir && sess.expanded[row.path] {
			delete(sess.expanded, row.path)
			m.bump(sess)
		} else {
			for i := at - 1; i >= 0; i-- {
				if rows[i].dir && rows[i].depth < row.depth {
					selectAt(i)
					break
				}
			}
		}
		return true
	case ui.KeyEnter:
		if row != nil {
			m.clickTree(sess, *row)
		}
		return true
	case ui.KeySlash:
		if focusSearch != nil {
			focusSearch()
		}
		return true
	case ui.KeyR:
		m.loadTree(sess, true)
		m.ensureDiffFiles(sess)
		return true
	}
	if row == nil {
		return false
	}
	if k.Key == ui.KeyA {
		path := row.path
		if row.dir {
			path += "/"
		}
		m.attachToPrompt(sess, "@"+path+" ")
		return true
	}
	if k.Key == ui.KeyO && !row.dir {
		m.runFileOp(sess, "file.openExternal", row.path, i18n.Peek("files.openedExternal"))
		return true
	}
	if k.Key == ui.KeyD {
		sess.scope.Set(scopeWorking)
		sess.locatePath = row.path
		m.bump(sess)
		m.app.RightPanel.Set("changes")
		return true
	}
	return false
}

func treeRowView(app *state.App, m *Model, sess *session, r treeRow, focus func()) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	row := ui.Row().Style(
		s.Height(24), s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Radius(8),
		s.Padding(0, 7, 0, 6+float32(r.depth)*14),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			sess.rev.Get()
			if sess.treeSel == r.path {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).
		Key("file:" + r.path).
		Role(ui.RoleButton).
		Label(func() string {
			if r.dir {
				return r.path + "/"
			}
			return r.path
		}).
		OnClick(func() {
			if focus != nil {
				focus()
			}
			m.clickTree(sess, r)
		}).
		PopoverMenu(func(menu *ui.Menu) { m.treeRowMenu(menu, sess, r) })
	if r.dir {
		row = row.Expanded(func() bool {
			sess.rev.Get()
			return sess.expanded[r.path]
		})
	}
	row.Children(func() {
		if r.dir {
			disclosure(app, func() bool { sess.rev.Get(); return sess.expanded[r.path] })
		} else {
			ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true))
		}
		ui.Text(r.name).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color {
				if r.state != stateNone {
					return stateColor(app.Palette.Get(), r.state)
				}
				return app.Palette.Get().Ink
			}),
		)
		ui.Show(func() bool { sess.rev.Get(); return r.state != stateNone }, func() {
			ui.Text(func() string {
				if r.dir {
					return "•"
				}
				return r.state.letter()
			}).Tooltip(func() string { return r.state.name() }).Style(
				s.Width(8), s.NoShrink(true), s.Font(theme.MonoFont), s.FontSize(sz.Mono),
				s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return stateColor(app.Palette.Get(), r.state) }),
			)
		}, func() {})
	})
}

func recentRowView(app *state.App, m *Model, sess *session, p string) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	name, dir := splitPath(p)
	ui.Row().Style(
		s.Height(28), s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Radius(8),
		s.Padding(0, 7, 0, 30), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).
		Key("recent:" + p).
		Role(ui.RoleButton).
		Label(p).
		Tooltip(p).
		OnClick(func() { m.openFile(sess, p) }).
		Children(func() {
			ui.Text(name).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if dir != "" {
				ui.Text(dir).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			} else {
				ui.Box().Style(s.Grow(1))
			}
			ui.Text(func() string { return i18n.T("files.recent") }).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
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

func contentView(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	c := sess.content
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(
			s.Height(30), s.Width(s.Fill), s.Padding(0, 4, 0, 4), s.Gap(2), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			base := sess.opened
			if i := strings.LastIndexByte(base, '/'); i >= 0 {
				base = base[i+1:]
			}
			ui.Row().Style(
				s.Height(26), s.Padding(0, 8), s.Gap(6), s.Align(s.Center),
				s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Menu }),
			).Children(func() {
				ui.Text(base).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.ButtonBase().
					Key("files-back").
					Role(ui.RoleButton).
					Label(func() string { return i18n.T("files.back") }).
					OnClick(func() { m.closeFile(sess) }).
					Style(s.Width(16), s.Height(16), s.Radius(4), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer)).
					Children(func() {
						fileIcon("close").Style(s.Width(10), s.Height(10), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
			})
		})
		ui.Row().Style(
			s.Height(30), s.Width(s.Fill), s.Padding(0, 8, 0, 6), s.Gap(6), s.Align(s.Center),
		).Children(func() {
			ui.Text(func() string {
				sess.rev.Get()
				return sess.opened
			}).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			neutralButton(app, func() string { return i18n.T("files.diffButton") }, "files-open-diff", func() {
				if p := sess.opened; p != "" {
					sess.scope.Set(scopeWorking)
					sess.locatePath = p
					m.bump(sess)
					m.app.RightPanel.Set("changes")
				}
			}, false)
			iconButton(app, "external", "files.menuOpenExternal", "files-external", func() {
				if p := sess.opened; p != "" {
					m.runFileOp(sess, "file.openExternal", p, i18n.Peek("files.openedExternal"))
				}
			})
		})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && len(contentModeOptions(c)) > 0
		}, func() {
			contentBar(app, m, sess, c)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && c.refErr != ""
		}, func() {
			errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, c.refErr) },
				func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && c.conflict != nil
		}, func() {
			conflictBar(app, m, sess, c)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.preview != nil && (c.mode == modePreview || c.mode < 0)
		}, func() {
			contentDynamic(app, m, sess, c)
		}, func() {
			ui.Show(func() bool {
				sess.rev.Get()
				return c == nil || (c.loading && !c.ready)
			}, func() {
				pendingRows(app, 6, 28, 8, 12, 8, 12)
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return !c.ready && c.errMsg != "" }, func() {
					errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, c.errMsg) },
						func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
				}, func() {
					ui.Show(func() bool { sess.rev.Get(); return c.ready && c.kind == contentError }, func() {
						errorRow(app, func() string {
							sess.rev.Get()
							if c.decodeErr {
								return i18n.T("files.imageDecode")
							}
							return couldNotRead(app, c.errMsg)
						}, func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
					}, func() {
						ui.Show(func() bool { sess.rev.Get(); return c.ready && c.kind == contentHint }, func() {
							placeholderLine(app, func() string {
								sess.rev.Get()
								return hintText(c.hint)
							})
						}, func() {
							contentDynamic(app, m, sess, c)
						})
					})
				})
			})
		})
	})
}

func (m *Model) editorView(sess *session, c *fileContent) ui.Element {
	if c.editor == nil {
		return ui.Box()
	}
	return editor.View(c.editor).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Key == ui.KeyS && ev.Mods == ui.Cmd {
			if s := sess.content; s != nil {
				m.saveContent(sess, s)
			}
			return true
		}
		return false
	}).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
}

func contentDynamic(app *state.App, m *Model, sess *session, c *fileContent) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		sess.rev.Get()
		if c.preview != nil && (c.mode == modePreview || c.mode < 0) {
			return "artifact|" + c.path
		}
		switch c.kind {
		case contentText:
			return "text|" + c.path
		case contentMarkdown:
			switch c.mode {
			case modeSource:
				return "md-src|" + c.path
			case modeEdit:
				return "md-edit|" + c.path
			}
			return "md|" + c.path
		case contentImage:
			return fmt.Sprintf("img|%s|%s|%d", c.path, c.rev, c.size)
		default:
			return "none"
		}
	}, func(key string) {
		if strings.HasPrefix(key, "artifact|") {
			if c.preview != nil {
				c.preview.View(app, sess.id, c.path)
			}
			return
		}
		switch {
		case c.kind == contentText || key == "md-src|"+c.path || key == "md-edit|"+c.path:
			m.editorView(sess, c)
			return
		case c.kind == contentMarkdown:
			opts := m.markdownOptions(sess, c)
			found := &ui.TextHighlight{
				Terms:   func() []string { return []string{sess.mdQuery.Get()} },
				Current: func() int { return sess.mdMatch.Get() },
			}
			ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.FindBar(sess.mdFind, sess.mdQuery, found.Count, sess.mdMatch)
				ui.Shortcut(ui.Cmd, ui.KeyF, func() { sess.mdFind.Set(true) })
				ui.ScrollView().Style(
					s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(8, 12),
				).Children(func() {
					markdown.View(func() string {
						sess.rev.Get()
						if sess.content != nil {
							return sess.content.text
						}
						return ""
					}, opts).HighlightText(found)
				})
			})
		case (c.kind == contentPDF || c.kind == contentAudio) && c.web != nil:
			ui.Column().Style(
				s.Width(s.Fill), s.Height(480), s.Padding(12),
			).Children(func() {
				if c.kind == contentAudio {
					ui.Box().Style(s.Width(s.Fill), s.Height(96), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
						ui.WebView(c.web).Style(s.Width(s.Fill), s.Height(s.Fill))
					})
					return
				}
				ui.Box().Style(s.Width(s.Fill), s.Height(456), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
					ui.WebView(c.web).Style(s.Width(s.Fill), s.Height(456))
				})
			})
		case c.kind == contentVideo && c.video != nil:
			ui.ScrollView().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12),
			).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
					ui.Video(c.video).Fit(ui.Contain).Style(
						s.Width(s.Fill), s.Height(300), s.Radius(8),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
					)
					ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
						neutralButton(app, func() string {
							if c.video != nil && c.video.IsPlaying() {
								return i18n.T("files.videoPause")
							}
							return i18n.T("files.videoPlay")
						}, "video-toggle", func() {
							if c.video == nil {
								return
							}
							if c.video.Playing() {
								c.video.Pause()
							} else {
								c.video.Play()
							}
						}, false)
						ui.Text(func() string {
							if c.video == nil {
								return ""
							}
							return fmt.Sprintf("%s / %s", formatDuration(c.video.Position().Milliseconds()), formatDuration(c.video.Duration().Milliseconds()))
						}).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				})
			})
		case c.kind == contentImage:
			ui.ScrollView().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12),
			).Children(func() {
				box := ui.Column().Style(s.Width(s.Fill))
				if c.imgW > 0 && c.imgH > 0 {
					box.Style(s.MaxWidth(float32(c.imgW)))
				}
				box.Children(func() {
					img := ui.Image(func() ui.ImageSource {
						sess.rev.Get()
						if sess.content != nil {
							return sess.content.img
						}
						return nil
					}).Fit(ui.Contain).Style(s.Width(s.Fill))
					if c.imgW > 0 && c.imgH > 0 {
						img.Style(s.Height(s.Fit), s.AspectRatio(float32(c.imgW)/float32(c.imgH)))
					} else {
						img.Style(s.MaxWidth(s.Percent(100)))
					}
				})
			})
		}
		switch c.kind {
		case contentMarkdown, contentImage, contentPDF, contentAudio, contentVideo:
			m.reg.NotesBar(app, sess.id, c.path)
		}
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
