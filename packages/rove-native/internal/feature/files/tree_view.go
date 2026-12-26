package files

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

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
