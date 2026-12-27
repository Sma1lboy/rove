package files

import (
	"fmt"
	"rove-native/internal/kit"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func changesBody(app *state.App, m *Model, sess *session) {
	ui.Watch(sess.scope.Get, func(v, _ int) { m.scopeChanged(sess, v) })
	ui.Watch(sess.ws.Get, func(v, _ bool) { m.wsChanged(sess, v) })
	ui.Watch(sess.searchQuery.Get, func(q, _ string) { m.searchQueryChanged(sess, q) })
	ui.Watch(sess.menuOpen.Get, func(open, _ bool) {
		if !open {
			sess.menuPanel.Set(panelScopes)
			sess.refQuery.Set("")
		}
	})
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(0, 4, 4, 0),
	).Children(func() {
		filesChangesStrip(app, m, sess)
		ui.Show(func() bool { sess.rev.Get(); return sess.fileNotice != "" }, func() {
			m.fileNoticeRow(app, sess)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return !sess.diffNotRepo }, func() {
			changesToolbar(app, m, sess)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return sess.diffNotRepo }, func() {
			placeholderLine(app, func() string { return i18n.T("files.noRepo") })
		}, func() {
			changesDoc(app, m, sess)
			ui.Show(func() bool {
				sess.rev.Get()
				kind := sess.doc.kind
				return kind != "diff" && kind != "" && len(m.adrift(sess, "")) > 0
			}, func() {
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(240)).Children(func() {
					m.adriftView(app, sess, "")
				})
			}, func() {})
			notesTray(app, m, sess)
		})
	})
}

func changesToolbar(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(8, 8, 0, 8), s.Gap(6)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			scopeMenu(app, m, sess)
			wsButton(app, m, sess)
			ui.Box().Style(s.Grow(1))
		})
		diffSearchRow(app, m, sess)
		ui.DynamicOn(func() string {
			sess.rev.Get()
			return fmt.Sprintf("%s|%s|%d", i18n.Current(), sess.doc.hash, len(sess.notes))
		}, func(_ string) {
			changesFacts(app, m, sess)
		})
	})
	overlapStrip(app, m, sess)
}

func changesFacts(app *state.App, m *Model, sess *session) {
	if sess.doc.kind != "diff" || len(sess.doc.blocks) == 0 {
		return
	}
	files := len(sess.doc.blocks)
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(24), s.Align(s.Center), s.Gap(8)).Children(func() {
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Wrap(true), s.Gap(4), s.Align(s.Center)).Children(func() {
			factLine(app, true, func() string {
				sess.rev.Get()
				if files == 1 {
					return fmt.Sprintf(i18n.T("files.totalsOne"), sess.doc.added, sess.doc.removed)
				}
				return fmt.Sprintf(i18n.T("files.totals"), files, sess.doc.added, sess.doc.removed)
			})
			factLine(app, false, func() string {
				sess.rev.Get()
				return fmt.Sprintf(i18n.T("files.viewedCount"), m.viewedCount(sess), files)
			})
		})
		if len(m.unsentPlaced(sess)) > 0 {
			iconButton(app, "message-next", "files.nextComment", "changes-next-comment", func() { m.nextComment(sess) })
		}
		if files > 1 {
			iconButton(app, "file-next", "files.nextFile", "changes-next", func() { m.nextFile(sess) })
			ui.Show(func() bool { sess.rev.Get(); return m.allFolded(sess) }, func() {
				iconButton(app, "list-tree", "files.unfoldAll", "changes-unfold", func() { m.foldAll(sess) })
			}, func() {
				iconButton(app, "fold", "files.foldAll", "changes-fold", func() { m.foldAll(sess) })
			})
		}
	})
	ui.Show(func() bool { return len(sess.doc.blocks) >= 2 }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Padding(0, 0, 6, 0)).Children(func() {
			factLine(app, true, func() string { sess.rev.Get(); return shapeText(sess.doc.blocks) })
		})
	}, func() {})
}

func wsButton(app *state.App, m *Model, sess *session) ui.Element {
	attrs := controlAttrs(app, 32, 16)
	attrs = append(attrs,
		s.Opacity(func() float32 {
			if sess.ws.Get() {
				return 1
			}
			return 0.6
		}),
		s.Underline(func() bool { return sess.ws.Get() }),
	)
	return ui.Button(i18n.Peek("files.ignoreWs")).
		Key("changes-ignore-ws").
		Tooltip(func() string { return i18n.T("files.ignoreWsHint") }).
		OnClick(func() { m.setIgnoreWs(!sess.ws.Peek()) }).
		Style(attrs...)
}

func diffSearchRow(app *state.App, m *Model, sess *session) ui.Element {
	sz := kit.Type(app)
	return ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(2)).Children(func() {
		ui.Box().Style(s.Width(224), s.MinWidth(0)).Children(func() {
			searchField(app, sess.searchQuery, "changes-search", "files.search", "files.searchHint", nil,
				func() bool { m.focusKeys(sess); return true },
				func(k ui.TextKey) bool {
					if k.Key != ui.KeyEnter {
						return false
					}
					if k.Mods == 0 {
						m.stepHit(sess, 1)
					} else if k.Mods == ui.Shift {
						m.stepHit(sess, -1)
					}
					return true
				}).Ref(&sess.dui.search)
		})
		ui.Show(func() bool { return sess.searchQuery.Get() != "" }, func() {
			ui.Text(func() string {
				sess.rev.Get()
				if len(sess.diffHits) == 0 {
					return i18n.T("files.searchNone")
				}
				return fmt.Sprintf(i18n.T("files.searchCount"), sess.diffAt+1, len(sess.diffHits))
			}).Style(
				s.FontSize(sz.Meta), s.NoShrink(true), s.Padding(0, 4),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			iconButton(app, "chevron-up", "files.searchPrev", "changes-search-prev", func() { m.stepHit(sess, -1) })
			iconButton(app, "chevron-down", "files.searchNext", "changes-search-next", func() { m.stepHit(sess, 1) })
		}, func() {})
	})
}

func changesDoc(app *state.App, m *Model, sess *session) {
	ui.Show(func() bool {
		sess.rev.Get()
		return sess.doc.kind == ""
	}, func() {
		pendingRows(app, 12, 20, 4, 12, 0, 12)
	}, func() {
		ui.Show(func() bool { sess.rev.Get(); return sess.doc.kind == "error" }, func() {
			errorRow(app, func() string { sess.rev.Get(); return sess.doc.errMsg }, nil, "", 12, 8, 12, 8, false)
		}, func() {
			ui.Show(func() bool { sess.rev.Get(); return sess.doc.kind == "turnNone" }, func() {
				placeholderLine(app, func() string { return i18n.T("files.turnNone") })
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return sess.doc.kind == "empty" }, func() {
					placeholderLine(app, func() string { return i18n.T("files.emptyDiff") })
				}, func() {
					ui.Show(func() bool { sess.rev.Get(); return sess.doc.kind == "note" }, func() {
						placeholderLine(app, func() string { sess.rev.Get(); return sess.doc.text })
					}, func() {
						changesListedHint(app, sess)
						ui.Column().Style(
							s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
							s.Opacity(func() float32 {
								sess.rev.Get()
								if sess.doc.loading && sess.doc.shown != sess.doc.want {
									return 0.5
								}
								return 1
							}),
						).
							Focusable().
							Ref(&sess.dui.keys).
							OnKey(func(k ui.KeyEvent) bool { return m.diffKey(sess, k) }).
							Children(func() { docList(app, m, sess) })
					})
				})
			})
		})
	})
}

func changesListedHint(app *state.App, sess *session) {
	sz := kit.Type(app)
	ui.Show(func() bool { sess.rev.Get(); return sess.doc.listed > 0 }, func() {
		ui.Text(func() string {
			sess.rev.Get()
			n := sess.doc.listed
			if n == 1 {
				return i18n.T("files.listedOnlyOne")
			}
			return fmt.Sprintf(i18n.T("files.listedOnly"), n)
		}).Style(
			s.Width(s.Fill), s.Padding(0, 8, 4, 8), s.FontSize(sz.Meta),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}, func() {})
}

func docList(app *state.App, m *Model, sess *session) {
	var list *ui.ListElement[docItem, string]
	list = ui.List(func() []docItem {
		sess.rev.Get()
		items := m.docItems(sess)
		if loc := sess.locatePath; loc != "" && !sess.doc.loading {
			for i, it := range items {
				if it.header && it.path == loc {
					sess.locatePath = ""
					m.dispatch(func() { list.ScrollTo(i, s.Start) })
					break
				}
			}
		}
		return items
	}, func(it docItem) string { return it.key }, func(it docItem, _ ui.ListRow) {
		switch {
		case it.header:
			docHeaderView(app, m, sess, it.path)
		case it.adrift:
			m.adriftView(app, sess, it.path)
		default:
			docBlockView(app, m, sess, it.path, it.hash)
		}
	}).Header(func(it docItem) bool { return it.header }).
		EstimatedRowHeight(160).Overscan(2).
		MadeWhileShown(func(it docItem) bool { return !it.header }).
		Label(func() string { return i18n.T("files.docLabel") }).
		Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
	sess.docList = list
}

func docHeaderView(app *state.App, m *Model, sess *session, path string) ui.Element {
	sz := kit.Type(app)
	foldHover := ui.NewSignal(false)
	viewHover := ui.NewSignal(false)
	block := func() *docBlock { return sess.doc.byPath[path] }
	folded := func() bool {
		sess.rev.Get()
		b := block()
		return b != nil && m.isFolded(sess, b)
	}
	viewed := func() bool {
		sess.rev.Get()
		b := block()
		return b != nil && m.isViewed(sess, b)
	}
	changedAgain := func() bool {
		sess.rev.Get()
		b := block()
		return b != nil && m.isChangedAgain(sess, b)
	}
	label := func() string {
		if folded() {
			return fmt.Sprintf(i18n.T("files.unfold"), path)
		}
		return fmt.Sprintf(i18n.T("files.fold"), path)
	}
	return ui.Column().Style(
		s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Box().Style(s.Height(8), s.Width(s.Fill))
		ui.Row().Style(
			s.Width(s.Fill), s.Height(22),
			s.BorderWidth(1, 0, 0, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
		).Children(func() {
			ui.ButtonBase().
				Key("diff-fold:"+path).
				Role(ui.RoleButton).
				Label(label).
				Expanded(folded).
				OnHover(foldHover.Set).
				OnClick(func() {
					sess.dui.cursor = diffCursor{on: true, path: path, row: -1}
					m.toggleFold(sess, path)
					m.applySearchMarks(sess)
					m.focusKeys(sess)
				}).
				Style(
					s.Grow(1), s.Height(22), s.Align(s.Center), s.Justify(s.Start), s.Gap(8),
					s.Radius(6), s.Cursor(s.CursorPointer), s.MinWidth(0),
					s.Opacity(func() float32 {
						if viewed() {
							return 0.6
						}
						return 1
					}),
					s.Background(func() s.Color {
						sess.rev.Get()
						if c := sess.dui.cursor; foldHover.Get() || c.on && c.row < 0 && c.path == path {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Box().Style(s.Width(14), s.Height(14), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true)).Children(func() {
					fileIcon("chevron-down").Style(
						s.Width(10), s.Height(10),
						s.Rotate(func() float32 {
							if folded() {
								return -90
							}
							return 0
						}),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				ui.Text(path).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.FontWeight(s.Semibold),
					s.MinWidth(0), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Show(func() bool {
					sess.rev.Get()
					b := block()
					return b != nil && b.added > 0
				}, func() {
					ui.Text(func() string {
						sess.rev.Get()
						if b := block(); b != nil {
							return fmt.Sprintf("+%d", b.added)
						}
						return ""
					}).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().DiffAdded }),
					)
				}, func() {})
				ui.Show(func() bool {
					sess.rev.Get()
					b := block()
					return b != nil && b.removed > 0
				}, func() {
					ui.Text(func() string {
						sess.rev.Get()
						if b := block(); b != nil {
							return fmt.Sprintf("−%d", b.removed)
						}
						return ""
					}).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().DiffRemoved }),
					)
				}, func() {})
				ui.Show(changedAgain, func() {
					ui.Text(func() string { return i18n.T("files.changedAgain") }).
						Tooltip(func() string { return i18n.T("files.changedAgainHint") }).
						Style(
							s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.NoShrink(true),
							s.Padding(0, 8), s.Radius(6), s.LineHeight(1.6),
							s.Background(func() s.Color { return app.Palette.Get().Warning.Alpha(0.14) }),
							s.TextColor(func() s.Color { return app.Palette.Get().Warning.Mix(app.Palette.Get().Ink, 0.15) }),
						)
				}, func() {})
			})
			ui.ButtonBase().
				Key("diff-viewed:"+path).
				Role(ui.RoleButton).
				Label(func() string {
					if viewed() {
						return fmt.Sprintf(i18n.T("files.unmarkViewed"), path)
					}
					return fmt.Sprintf(i18n.T("files.markViewed"), path)
				}).
				OnHover(viewHover.Set).
				OnClick(func() { m.toggleViewed(sess, path) }).
				Style(
					s.Height(22), s.Padding(0, 8), s.Radius(6), s.NoShrink(true),
					s.Align(s.Center), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if viewHover.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Text(func() string {
					if viewed() {
						return i18n.T("files.viewedOn")
					}
					return i18n.T("files.viewed")
				}).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono),
					s.Underline(func() bool { return viewHover.Get() }),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						return p.Accent.Mix(p.Ink, 0.15)
					}),
				)
			})
		})
	})
}

func docBlockView(app *state.App, m *Model, sess *session, path, hash string) ui.Element {
	b := sess.doc.byPath[path]
	if b == nil || b.hash != hash {
		return ui.Box()
	}
	return ui.Column().Style(s.Width(s.Fill)).Children(func() {
		shift, _ := m.gutterShift(b)
		metaPad := shift + float32(m.monoSize())*1.1
		for _, line := range b.meta {
			note := readStub(line)
			if note == nil {
				docMetaLine(app, line, metaPad)
				continue
			}
			docMetaLine(app, noteTextPeek(note), metaPad)
			if note.Kind == "repo" {
				continue
			}
			open := i18n.Peek("files.openFile")
			ui.Row().Style(s.Width(s.Fill), s.Padding(2, 12, 2, metaPad)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "diff-open:" + path, Label: kit.Fixed(open), Height: 24, OnClick: func() {
					m.openFile(sess, path)
					app.RightPanel.Set("files")
				}})
			})
		}
		if b.hasHunks && b.hasPatch {
			st := m.blockDiffState(sess, b)
			m.applyBlockMarks(sess, b, st)
			shift, colW := m.gutterShift(b)
			bs := sess.blockStates[b.path]
			ui.Box().Style(s.Width(s.Fill)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(0, 0, 0, shift)).Children(func() {
					editor.DiffView(st).Style(s.Width(s.Fill))
				})
				ui.Box().Style(
					s.Position(s.Absolute), s.Left(0), s.Top(0), s.Bottom(0), s.Width(shift),
				).Draw(func(p *ui.Painter, r ui.Rect) {
					if bs != nil {
						m.drawGutter(p, r, st, b, &bs.gutter, bs.covered, shift, colW)
					}
				})
			})
		} else if b.parseErr != "" {
			errorRow(app, func() string { return b.parseErr }, nil, "", 4, 12, 4, 12, false)
		}
	})
}

func docMetaLine(app *state.App, text string, leftPad float32) {
	sz := kit.Type(app)
	ui.Text(text).Selectable().Style(
		s.Width(s.Fill), s.Padding(0, 12, 0, leftPad),
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(1.4),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}
