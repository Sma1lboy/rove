package docs

import (
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func compactAge(d time.Duration) string {
	if d < time.Minute {
		return trPeek("docs.today")
	}
	if d < time.Hour {
		return strconv.Itoa(int(d.Minutes())) + "m"
	}
	if d < 24*time.Hour {
		return strconv.Itoa(int(d.Hours())) + "h"
	}
	return strconv.Itoa(int(d.Hours()/24)) + "d"
}

func ageOf(iso string) string {
	t, err := time.Parse(time.RFC3339, iso)
	if err != nil {
		return ""
	}
	return compactAge(time.Since(t))
}

func authorName(by DocAuthor) string {
	switch by.Kind {
	case "person":
		return trPeek("docs.byYou")
	case "session":
		if by.Title != "" {
			return by.Title
		}
		return trPeek("docs.byUnknown")
	}
	return trPeek("docs.byUnknown")
}

func sectionView(app *state.App, m *Model, taskID string) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	m.sectionTask = taskID
	ui.OnCleanup(func() {
		if m.sectionTask == taskID {
			m.sectionTask = ""
		}
	})
	ui.Watch(app.RightPanel.Get, func(_, _ string) { m.wakeList(taskID) })
	ui.Watch(app.Selected.Get, func(_, _ string) { m.wakeList(taskID) })
	if c := ui.Current(); c != nil {
		c.Post(func() { m.wakeList(taskID) })
	} else {
		m.wakeList(taskID)
	}
	list := m.listFor(taskID)
	ui.Show(func() bool {
		list.rev.Get()
		return !list.notHere && (list.loaded || list.failed || list.loading)
	}, func() {
		sectionBody(app, m, taskID, list)
	}, func() {})
	newDocDialog(app, m)
	renameDocDialog(app, m)
	importDocDialog(app, m)
}

func sectionBody(app *state.App, m *Model, taskID string, list *listState) {
	sz := editorui.TypeScale(app)
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(0, 0, 6, 0), s.Gap(2),
		s.BorderWidth(0, 0, 1, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(28), s.Padding(0, 2, 0, 0), s.Gap(2), s.Align(s.Center),
		).Children(func() {
			hover := ui.NewSignal(false)
			openBtn := ui.ButtonBase().Key("docs-section-toggle").Role(ui.RoleButton).
				Label(func() string { return tr("docs.title") }).
				Expanded(func() bool { list.rev.Get(); return list.open }).
				OnHover(hover.Set).
				OnClick(func() {
					list.open = !list.open
					list.bump()
				}).
				Style(
					s.Grow(1), s.Height(26), s.Padding(0, 6), s.Gap(6), s.Align(s.Center), s.Justify(s.Start),
					s.Cursor(s.CursorPointer), s.Radius(6),
					s.Background(func() s.Color {
						if hover.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				)
			openBtn.Children(func() {
				ui.Dynamic(func() {
					name := "chevron-right"
					if list.open {
						name = "chevron-down"
					}
					icons.Icon(name).Style(
						s.Width(12), s.Height(12),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				ui.Text(func() string { return tr("docs.title") }).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			editorui.IconButton(app, "file", "docs.importTitle", "docs-import-open", func() {
				m.openImportDialog(taskID)
			})
			editorui.IconButton(app, "plus", "docs.new", "docs-new-open", func() {
				m.openNewDialog(taskID)
			})
		})
		ui.Show(func() bool { list.rev.Get(); return list.open }, func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				ui.Show(func() bool { list.rev.Get(); return list.failed && !list.loaded }, func() {
					editorui.ErrorRow(app, func() string {
						list.rev.Get()
						return fill(tr("artifact.failed"), "error", list.err)
					}, func() { m.loadList(taskID, true) }, "docs-list-retry", 4, 10, 8, 10)
				}, func() {
					ui.Show(func() bool { list.rev.Get(); return list.loaded && len(list.docs) == 0 }, func() {
						editorui.NoteLine(app, func() string { return tr("docs.empty") })
					}, func() {
						ui.Show(func() bool { list.rev.Get(); return list.stale }, func() {
							editorui.NoteLine(app, func() string { return tr("artifact.stale") })
						}, func() {})
						ui.Dynamic(func() {
							list.rev.Get()
							docsRows(app, m, taskID, list)
						})
					})
				})
				ui.Dynamic(func() {
					list.rev.Get()
					deletedDocs(app, m, taskID, list)
				})
			})
		}, func() {})
	})
}

func docsRows(app *state.App, m *Model, taskID string, list *listState) {
	sz := editorui.TypeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
		for _, doc := range list.docs {
			d := doc
			hover := ui.NewSignal(false)
			ui.Row().Style(
				s.Width(s.Fill), s.Height(26), s.Padding(0, 2, 0, 4), s.Gap(2), s.Align(s.Center),
				s.Radius(6),
				s.Background(func() s.Color {
					if m.active[taskID] == d.Name && m.app.RightPanel.Get() == "doc" {
						return app.Palette.Get().AccentSoft
					}
					if hover.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).Children(func() {
				main := ui.ButtonBase().Key("doc-row:"+d.Name).Role(ui.RoleButton).
					Label(func() string { return d.Name }).
					Tooltip(func() string { return d.Path }).
					OnHover(hover.Set).
					OnClick(func() { m.openDoc(taskID, d.Name, false) }).
					Style(
						s.Grow(1), s.MinWidth(0), s.Height(26), s.Padding(0, 4, 0, 6), s.Gap(6),
						s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
						s.Background(s.Transparent), s.BorderWidth(0),
					)
				main.Children(func() {
					ui.Text(d.Name).Style(
						s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true), s.Justify(s.Start),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string { return ageOf(d.ModifiedAt) }).Style(
						s.FontSize(sz.Meta), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				menuSig := list.menuFor(d.Name)
				menuBtn := ui.Box().Style(
					s.Width(22), s.Height(22), s.Radius(6), s.NoShrink(true),
					s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
				).Role(ui.RoleButton).
					Label(func() string { return tr("docs.moreActions") }).
					Tooltip(func() string { return tr("docs.moreActions") }).
					OnClick(func() { menuSig.Set(!menuSig.Peek()) }).Children(func() {
					icons.Icon("dots").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				ui.Popover(menuBtn, menuSig, func(panel ui.Element) {
					panel.Style(s.Width(190), s.Padding(4))
					docMenuItems(app, m, taskID, d.Name, d.Path, list, menuSig)
				})
			})
		}
	})
}

func docMenuItems(app *state.App, m *Model, taskID, name, path string, list *listState, menuSig *ui.Signal[bool]) {
	sz := editorui.TypeScale(app)
	item := func(label func() string, key string, danger bool, run func()) {
		ui.Button(label).Key(key).
			OnClick(func() {
				menuSig.Set(false)
				run()
			}).Style(
			s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Justify(s.Start), s.FontSize(sz.Meta),
			s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
			s.TextColor(func() s.Color {
				if danger {
					return editorui.ErrorInk(app)
				}
				return app.Palette.Get().Ink
			}),
		)
	}
	item(func() string { return tr("docs.mention") }, "doc-menu-mention:"+name, false, func() {
		m.addToMessage(taskID, path+" ", true)
	})
	item(func() string { return tr("docs.copyPath") }, "doc-menu-copy:"+name, false, func() {
		m.copyText(path, name)
	})
	item(func() string { return tr("docs.share") }, "doc-menu-share:"+name, false, func() {
		m.openShareDialog(taskID, name)
	})
	item(func() string { return tr("docs.export") }, "doc-menu-export:"+name, false, func() {
		m.openExportDialog(taskID, name)
	})
	item(func() string { return tr("docs.download") }, "doc-menu-download:"+name, false, func() {
		m.downloadDoc(taskID, name)
	})
	item(func() string { return tr("docs.rename") }, "doc-menu-rename:"+name, false, func() {
		m.openRenameDialog(taskID, name)
	})
	item(func() string { return tr("docs.delete") }, "doc-menu-delete:"+name, true, func() {
		m.removeDoc(taskID, name)
	})
}

func deletedDocs(app *state.App, m *Model, taskID string, list *listState) {
	sz := editorui.TypeScale(app)
	ui.Show(func() bool { list.rev.Get(); return len(list.deleted) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Button(func() string {
				list.rev.Get()
				return fill(tr("docs.deletedCount"), "count", strconv.Itoa(len(list.deleted)))
			}).Key("docs-deleted-toggle").
				OnClick(func() {
					list.deletedOpen = !list.deletedOpen
					list.bump()
				}).Style(
				s.Width(s.Fill), s.Height(26), s.Padding(0, 8), s.Justify(s.Start), s.FontSize(sz.Meta),
				s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool { list.rev.Get(); return list.deletedOpen }, func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					deleted := append([]ListedHistory(nil), list.deleted...)
					for _, gone := range deleted {
						g := gone
						ui.Row().Style(
							s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Gap(6), s.Align(s.Center),
						).Children(func() {
							ui.Text(g.Name).Style(
								s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							ui.Text(func() string {
								return authorName(g.Latest.By) + " · " + ageOf(g.Latest.At)
							}).Style(
								s.FontSize(sz.Meta), s.NoShrink(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
							editorui.IconButton(app, "repeat", "docs.restoreDeleted", "docs-deleted-restore:"+g.Name, func() {
								m.restoreDeleted(taskID, g)
							})
						})
					}
				})
			}, func() {})
		})
	}, func() {})
}
