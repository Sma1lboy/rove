package files

import (
	"fmt"
	"rove-native/internal/theme"
	"strconv"
	"strings"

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
		ui.Show(func() bool { sess.rev.Get(); return !sess.diffNotRepo }, func() {
			changesToolbar(app, m, sess)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return sess.diffNotRepo }, func() {
			placeholderLine(app, func() string { return i18n.T("files.noRepo") })
		}, func() {
			changesDoc(app, m, sess)
			notesTray(app, m, sess)
		})
	})
}

func changesToolbar(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(8, 8, 0, 8), s.Gap(6)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			scopeMenu(app, m, sess)
			wsButton(app, sess)
			ui.Box().Style(s.Grow(1))
		})
		diffSearchRow(app, m, sess)
		ui.DynamicOn(func() string {
			sess.rev.Get()
			return fmt.Sprintf("%s|%s", i18n.Current(), sess.doc.hash)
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

func scopeMenu(app *state.App, m *Model, sess *session) ui.Element {
	sz := typeScale(app)
	anchor := ui.ButtonBase().
		Key("changes-scope").
		Role(ui.RoleButton).
		Label(func() string { return m.scopeLabel(sess) }).
		Tooltip(func() string { return m.scopeLabel(sess) }).
		Expanded(func() bool { return sess.menuOpen.Get() }).
		OnClick(func() { sess.menuOpen.Set(!sess.menuOpen.Peek()) }).
		Style(append(controlButtonAttrs(app, 12), s.MaxWidth(248))...)
	anchor.Children(func() {
		ui.Text(func() string { return m.scopeLabel(sess) }).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		fileIcon("chevron-down").Style(s.Width(10), s.Height(10), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	})
	ui.Popover(anchor, sess.menuOpen, func(panel ui.Element) {
		panel.Style(s.Padding(4), s.Radius(12), s.MinWidth(240), s.MaxWidth(320)).Children(func() {
			ui.DynamicOn(func() string { return fmt.Sprint(sess.menuPanel.Get()) }, func(_ string) {
				if sess.menuPanel.Peek() == panelScopes {
					scopePanel(app, m, sess)
				} else {
					refPanel(app, m, sess)
				}
			})
		})
	}, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 4})
	return anchor
}

func menuItemStyle(app *state.App, hover *ui.Signal[bool]) []s.Attr {
	return []s.Attr{
		s.Height(28), s.Width(s.Fill), s.Padding(0, 8), s.Radius(6),
		s.Direction(s.Horizontal), s.Justify(s.Start),
		s.Align(s.Center), s.Gap(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hover.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	}
}

func scopePanel(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	scopes := scopeChoices(sess)
	cur := sess.scope.Peek()
	turn := cur == scopeTurn
	against := scopeAgainst(sess)
	ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
		for i := range scopes {
			choice := scopes[i]
			selected := cur == choice.value
			hover := ui.NewSignal(false)
			ui.ButtonBase().
				Key("scope:" + choice.key).
				Role(ui.RoleMenuItem).
				Label(func() string { return i18n.Peek(choice.key) }).
				OnHover(hover.Set).
				OnClick(func() {
					sess.menuOpen.Set(false)
					sess.scope.Set(choice.value)
				}).
				Style(menuItemStyle(app, hover)...).
				Children(func() {
					ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						if selected {
							fileIcon("check").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
						}
					})
					ui.Text(i18n.Peek(choice.key)).Style(s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				})
		}
		if against == "" {
			return
		}
		ui.Box().Style(s.Height(1), s.Width(s.Fill), s.Margin(4, 0),
			s.Background(func() s.Color { return app.Palette.Get().Line }))
		hover := ui.NewSignal(false)
		text := func() string {
			if turn {
				return i18n.T("files.pickTurn")
			}
			return fmt.Sprintf(i18n.T("files.compareAgainst"), against)
		}
		ui.ButtonBase().
			Key("changes-pick-ref").
			Role(ui.RoleMenuItem).
			Label(text).
			OnHover(hover.Set).
			OnClick(func() {
				if turn {
					m.openTurnPanel(sess)
				} else {
					m.openBasePanel(sess)
				}
			}).
			Style(menuItemStyle(app, hover)...).
			Children(func() {
				ui.Text(text).Style(s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
	})
}

func refPanel(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	turn := sess.menuPanel.Peek() == panelTurn
	placeholder := "files.basePlaceholder"
	if turn {
		placeholder = "files.turnPlaceholder"
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.TextInput(sess.refQuery).
			Placeholder(func() string { return i18n.T(placeholder) }).
			OnTextKey(func(k ui.TextKey) bool {
				switch k.Key {
				case ui.KeyEscape:
					sess.menuOpen.Set(false)
					return true
				case ui.KeyEnter:
					if turn {
						n, _ := strconv.Atoi(strings.TrimPrefix(strings.TrimSpace(sess.refQuery.Peek()), "#"))
						m.pickTurn(sess, n)
					} else {
						m.pickBase(sess, strings.TrimSpace(sess.refQuery.Peek()))
					}
					return true
				}
				return false
			}).
			Key("changes-ref-query").
			Label(func() string { return i18n.T(placeholder) }).
			AutoFocus().
			Style(
				s.Width(s.Fill), s.Height(28), s.Padding(2, 8), s.Radius(6),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(s.Transparent), s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)),
			)
		ui.Show(func() bool { return sess.refsErr != "" }, func() {
			ui.Text(func() string {
				sess.rev.Get()
				return fmt.Sprintf(i18n.T("files.couldNotRead"), sess.refsErr)
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return errorInk(app) }),
			)
		}, func() {})
		ui.DynamicOn(func() string {
			return fmt.Sprintf("%s|%v", sess.refQuery.Get(), sess.rev.Get())
		}, func(_ string) {
			if turn {
				turnList(app, m, sess)
			} else {
				baseList(app, m, sess)
			}
		})
	})
}

func baseList(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	choices := baseChoices(sess, sess.refQuery.Peek())
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(264)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
			for i := range choices {
				c := choices[i]
				hover := ui.NewSignal(false)
				row := ui.ButtonBase().
					Key(fmt.Sprintf("ref:%d:%s", i, c.ref)).
					Role(ui.RoleMenuItem).
					Label(c.text).
					OnHover(hover.Set).
					OnClick(func() { m.pickBase(sess, c.ref) }).
					Style(menuItemStyle(app, hover)...)
				row.Children(func() {
					ui.Text(c.text).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if c.accent {
								p := app.Palette.Get()
								return p.Accent.Mix(p.Ink, 0.15)
							}
							return app.Palette.Get().Ink
						}),
					)
					if c.dim != "" {
						ui.Text(c.dim).Style(
							s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true), s.MaxWidth(150),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
				})
			}
		})
	})
}

func turnList(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	choices := turnChoices(sess, sess.refQuery.Peek())
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(264)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
			for i := range choices {
				c := choices[i]
				hover := ui.NewSignal(false)
				row := ui.ButtonBase().
					Key(fmt.Sprintf("turn:%d", c.n)).
					Role(ui.RoleMenuItem).
					Label(c.text).
					OnHover(hover.Set).
					OnClick(func() { m.pickTurn(sess, c.n) }).
					Style(menuItemStyle(app, hover)...)
				row.Children(func() {
					ui.Text(c.text).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if c.accent {
								p := app.Palette.Get()
								return p.Accent.Mix(p.Ink, 0.15)
							}
							return app.Palette.Get().Ink
						}),
					)
					if c.dim != "" {
						ui.Text(c.dim).Style(
							s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
				})
			}
		})
	})
}

func layoutMenu(app *state.App, m *Model, sess *session) ui.Element {
	sz := typeScale(app)
	open := ui.NewSignal(false)
	cur := func() int { return sess.layout.Peek() }
	label := func() string {
		sess.layout.Get()
		if editor.DiffLayout(cur()) == editor.DiffSplit {
			return i18n.T("files.layoutSplitLabel")
		}
		return i18n.T("files.layoutUnifiedLabel")
	}
	anchor := ui.ButtonBase().
		Key("changes-layout").
		Role(ui.RoleButton).
		Label(label).
		Tooltip(func() string { return i18n.T("files.layoutLabel") }).
		Expanded(func() bool { return open.Get() }).
		OnClick(func() { open.Set(!open.Peek()) }).
		Style(controlButtonAttrs(app, 10)...)
	anchor.Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		fileIcon("chevron-down").Style(s.Width(10), s.Height(10), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	})
	ui.Popover(anchor, open, func(panel ui.Element) {
		panel.Style(s.Padding(4), s.Radius(12), s.MinWidth(160)).Children(func() {
			for _, opt := range []struct {
				v   editor.DiffLayout
				key string
			}{
				{editor.DiffSplit, "files.layoutSplit"},
				{editor.DiffUnified, "files.layoutUnified"},
			} {
				o := opt
				hover := ui.NewSignal(false)
				on := cur() == int(o.v)
				ui.ButtonBase().
					Key("layout:" + o.key).
					Role(ui.RoleMenuItem).
					Label(func() string { return i18n.Peek(o.key) }).
					OnHover(hover.Set).
					OnClick(func() {
						open.Set(false)
						sess.layout.Set(int(o.v))
						m.bump(sess)
					}).
					Style(menuItemStyle(app, hover)...).
					Children(func() {
						ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
							if on {
								fileIcon("check").Style(s.Width(12), s.Height(12),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
							}
						})
						ui.Text(i18n.Peek(o.key)).Style(s.FontSize(sz.Meta), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
					})
			}
		})
	}, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 4})
	return anchor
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

func diffSearchRow(app *state.App, m *Model, sess *session) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(2)).Children(func() {
		ui.TextInput(sess.searchQuery).
			Placeholder(func() string { return i18n.T("files.searchHint") }).
			OnTextKey(func(k ui.TextKey) bool {
				switch k.Key {
				case ui.KeyEscape:
					if sess.searchQuery.Peek() != "" {
						sess.searchQuery.Set("")
						return true
					}
				case ui.KeyEnter:
					if k.Mods == 0 {
						m.stepHit(sess, 1)
					} else if k.Mods == ui.Shift {
						m.stepHit(sess, -1)
					}
					return true
				}
				return false
			}).
			Key("changes-search").
			Label(func() string { return i18n.T("files.search") }).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(32), s.Padding(4, 28, 4, 32), s.Radius(8),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(s.Transparent),
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)),
				s.Hover(s.BorderColor(s.Palette.BorderStrong)),
			).
			Children(func() {
				ui.Box().Style(
					s.Position(s.Absolute), s.Left(12), s.Top(0), s.Bottom(0), s.Width(16),
					s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
				).Children(func() {
					fileIcon("search").Style(s.Width(16), s.Height(16),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				})
				ui.Show(func() bool { return sess.searchQuery.Get() != "" }, func() {
					hover := ui.NewSignal(false)
					ui.Box().Style(
						s.Position(s.Absolute), s.Right(8), s.Top(0), s.Bottom(0), s.Width(20),
						s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
					).OnHover(hover.Set).
						Role(ui.RoleButton).
						Label(func() string { return i18n.T("files.searchClear") }).
						OnClick(func() { sess.searchQuery.Set("") }).
						Children(func() {
							fileIcon("close").Style(s.Width(12), s.Height(12),
								s.TextColor(func() s.Color {
									if hover.Get() {
										return app.Palette.Get().Ink
									}
									return app.Palette.Get().Subtle
								}))
						})
				})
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
						docList(app, m, sess)
					})
				})
			})
		})
	})
}

func changesListedHint(app *state.App, sess *session) {
	sz := typeScale(app)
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
	if loc := sess.locatePath; loc != "" && len(sess.doc.blocks) > 0 {
		for i, it := range m.docItems(sess) {
			if it.header && it.path == loc {
				list.ScrollTo(i, s.Start)
				sess.locatePath = ""
				break
			}
		}
	}
}

func docHeaderView(app *state.App, m *Model, sess *session, path string) ui.Element {
	sz := typeScale(app)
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
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.FontWeight(s.Semibold),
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
			text := line
			if note := readStub(line); note != nil {
				text = noteTextPeek(note)
			}
			docMetaLine(app, text, metaPad)
		}
		if b.hasHunks && b.hasPatch {
			ui.DynamicOn(func() string {
				return fmt.Sprint(sess.layout.Get())
			}, func(k string) {
				lay := editor.DiffUnified
				var n int
				if _, err := fmt.Sscanf(k, "%d", &n); err == nil {
					lay = editor.DiffLayout(n)
				}
				st := m.blockDiffState(sess, b, lay)
				m.applyBlockSearch(sess, b, st)
				if lay != editor.DiffUnified {
					editor.DiffView(st).Style(s.Width(s.Fill))
					return
				}
				shift, colW := m.gutterShift(b)
				bs := sess.blockStates[fmt.Sprintf("%s|%d", b.path, lay)]
				ui.Box().Style(s.Width(s.Fill)).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Padding(0, 0, 0, shift)).Children(func() {
						editor.DiffView(st).Style(s.Width(s.Fill))
					})
					ui.Box().Style(
						s.Position(s.Absolute), s.Left(0), s.Top(0), s.Bottom(0), s.Width(shift),
					).Draw(func(p *ui.Painter, r ui.Rect) {
						if bs != nil {
							m.drawGutter(p, r, st, b, &bs.gutter, shift, colW)
						}
					})
				})
			})
		} else if b.parseErr != "" {
			errorRow(app, func() string { return b.parseErr }, nil, "", 4, 12, 4, 12, false)
		}
	})
}

func docMetaLine(app *state.App, text string, leftPad float32) {
	sz := typeScale(app)
	ui.Text(text).Selectable().Style(
		s.Width(s.Fill), s.Padding(0, 12, 0, leftPad),
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(1.4),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}
