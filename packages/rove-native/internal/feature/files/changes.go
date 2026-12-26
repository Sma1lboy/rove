package files

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func changesBody(app *state.App, m *Model, sess *session) {
	ui.Watch(sess.scope.Get, func(v, _ int) { m.scopeChanged(sess, v) })
	ui.Watch(sess.ws.Get, func(v, _ bool) { m.wsChanged(sess, v) })
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(0, 4, 4, 0),
	).Children(func() {
		ui.Show(func() bool { sess.rev.Get(); return !sess.diffNotRepo }, func() {
			changesToolbar(app, m, sess)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return sess.diffNotRepo }, func() {
			placeholderLine(app, func() string { return i18n.T("files.noRepo") })
		}, func() {
			changesDoc(app, m, sess)
		})
	})
}

func changesToolbar(app *state.App, m *Model, sess *session) {
	ui.DynamicOn(func() string {
		sess.rev.Get()
		return fmt.Sprintf("%s|%d|%v|%s|%s|%s", i18n.Current(), sess.scope.Get(), sess.ws.Get(), sess.base, sess.pickedBase, sess.doc.hash)
	}, func(_ string) {
		ui.Column().Style(s.Width(s.Fill), s.Padding(8, 8, 0, 8), s.Gap(4)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(12)).Children(func() {
				scopeMenu(app, sess)
				wsButton(app, sess)
				ui.Box().Style(s.Grow(1))
			})
			if sess.doc.kind == "diff" && len(sess.doc.blocks) > 0 {
				files := len(sess.doc.blocks)
				ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Align(s.Center), s.Gap(8)).Children(func() {
					factLine(app, true, func() string {
						if files == 1 {
							return fmt.Sprintf(i18n.T("files.totalsOne"), sess.doc.added, sess.doc.removed)
						}
						return fmt.Sprintf(i18n.T("files.totals"), files, sess.doc.added, sess.doc.removed)
					})
					factLine(app, false, func() string {
						return fmt.Sprintf(i18n.T("files.viewedCount"), m.viewedCount(sess), files)
					})
					if shapeText(sess.doc.blocks) != "" {
						factLine(app, false, func() string { return shapeText(sess.doc.blocks) })
					}
					ui.Box().Style(s.Grow(1))
					if files > 1 {
						iconButton(app, "file-next", "files.nextFile", "changes-next", func() { m.nextFile(sess) })
						ui.Show(func() bool { sess.rev.Get(); return m.allFolded(sess) }, func() {
							iconButton(app, "list-tree", "files.unfoldAll", "changes-unfold", func() { m.foldAll(sess) })
						}, func() {
							iconButton(app, "fold", "files.foldAll", "changes-fold", func() { m.foldAll(sess) })
						})
					}
				})
			}
		})
	})
}

func scopeMenu(app *state.App, sess *session) ui.Element {
	type option struct {
		value int
		key   string
	}
	options := []option{{scopeWorking, "files.scopeWorking"}}
	if sess.base != "" {
		options = []option{
			{scopeAll, "files.scopeAll"},
			{scopeWorking, "files.scopeWorking"},
			{scopeCommitted, "files.scopeCommitted"},
		}
	}
	shown := ""
	matches := false
	for _, opt := range options {
		if opt.value == sess.scope.Peek() {
			shown = i18n.Peek(opt.key)
			matches = true
		}
	}
	if !matches {
		shown = i18n.Peek(options[0].key)
	}
	against := sess.pickedBase
	if against == "" {
		against = sess.base
	}
	label := shown
	if against != "" {
		label = fmt.Sprintf(i18n.Peek("files.scopeMenu"), against, shown)
	}
	btn := ui.PopoverMenuButton(label, func(menu *ui.Menu) {
		for _, opt := range options {
			choice := opt
			menu.Item(i18n.Peek(choice.key)).Checked(sess.scope.Peek() == choice.value).OnClick(func() {
				sess.scope.Set(choice.value)
			})
		}
	}, ui.PopoverMenuButtonOptions{
		Item: s.Of(s.Padding(4, 8), s.Radius(8)),
	}).Key("changes-scope").
		Tooltip(label).
		Style(append(controlAttrs(app, 32, 16), s.MaxWidth(248))...)
	return btn
}

func wsButton(app *state.App, sess *session) ui.Element {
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
		OnClick(func() { sess.ws.Set(!sess.ws.Peek()) }).
		Style(attrs...)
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
						docList(app, m, sess)
					})
				})
			})
		})
	})
}

func changesListedHint(app *state.App, sess *session) {
	ui.Show(func() bool { sess.rev.Get(); return sess.doc.listed > 0 }, func() {
		ui.Text(func() string {
			sess.rev.Get()
			n := sess.doc.listed
			if n == 1 {
				return i18n.T("files.listedOnlyOne")
			}
			return fmt.Sprintf(i18n.T("files.listedOnly"), n)
		}).Style(
			s.Width(s.Fill), s.Padding(0, 8, 4, 8), s.FontSize(12),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}, func() {})
}

func docList(app *state.App, m *Model, sess *session) {
	list := ui.List(func() []docItem {
		sess.rev.Get()
		return m.docItems(sess)
	}, func(it docItem) string { return it.key }, func(it docItem, _ ui.ListRow) {
		if it.header {
			docHeaderView(app, m, sess, it.path)
		} else {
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
				OnClick(func() { m.toggleFold(sess, path) }).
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
						if foldHover.Get() {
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
					s.Font("monospace"), s.FontSize(12), s.FontWeight(s.Semibold),
					s.Grow(1), s.SingleLine(true),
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
						s.FontSize(12), s.FontWeight(s.Medium), s.NoShrink(true),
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
						s.FontSize(12), s.FontWeight(s.Medium), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().DiffRemoved }),
					)
				}, func() {})
				ui.Show(changedAgain, func() {
					ui.Text(func() string { return i18n.T("files.changedAgain") }).
						Tooltip(func() string { return i18n.T("files.changedAgainHint") }).
						Style(
							s.FontSize(12), s.FontWeight(s.Medium), s.NoShrink(true),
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
					s.Font("monospace"), s.FontSize(12),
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
		for _, line := range b.meta {
			text := line
			if note := readStub(line); note != nil {
				text = noteText(note)
			}
			docMetaLine(app, text)
		}
		if b.hasHunks && b.hasPatch {
			ui.DynamicOn(func() string {
				sess.layout.Get()
				return fmt.Sprintf("%s|%d", b.hash, sess.layout.Get())
			}, func(_ string) {
				st := m.blockDiffState(sess, b, editor.DiffLayout(sess.layout.Get()))
				editor.DiffView(st).Style(s.Width(s.Fill))
			})
		} else if b.parseErr != "" {
			errorRow(app, func() string { return b.parseErr }, nil, "", 4, 12, 4, 12, false)
		}
	})
}

func docMetaLine(app *state.App, text string) {
	ui.Text(text).Selectable().Style(
		s.Width(s.Fill), s.Padding(0, 12, 0, 108),
		s.Font("monospace"), s.FontSize(12), s.LineHeight(1.4),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}
