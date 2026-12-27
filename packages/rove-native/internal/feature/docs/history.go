package docs

import (
	"fmt"
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func versionNote(v DocVersion) string {
	switch v.Action {
	case "imported":
		path := ""
		if v.Source != nil {
			path = v.Source.Path
		}
		return fill(tr("docs.imported"), "path", path)
	case "renamed":
		return fill(tr("docs.renamed"), "name", v.Name)
	}
	key := "docs.action." + v.Action
	text := tr(key)
	if text == key {
		return tr("docs.action.edited")
	}
	return text
}

func historyView(app *state.App, m *Model, e *docEntry) {
	sz := kit.Type(app)
	h := e.history
	ui.Show(func() bool { e.rev.Get(); return h.failed && !h.loaded }, func() {
		editorui.ErrorRow(app, func() string {
			e.rev.Get()
			return fill(tr("artifact.failed"), "error", h.err)
		}, func() { m.loadHistory(e, true) }, "doc-history-retry", 8, 12, 8, 12)
	}, func() {
		ui.Show(func() bool { e.rev.Get(); return !h.loaded }, func() {
			editorui.PendingRows(app, 6, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { e.rev.Get(); return len(h.versions) == 0 }, func() {
				editorui.PlaceholderLine(app, func() string { return tr("docs.noVersions") })
			}, func() {
				ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(4, 6)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						ui.Dynamic(func() {
							e.rev.Get()
							versions := append([]DocVersion(nil), h.versions...)
							for i, version := range versions {
								v := version
								latest := i == 0
								var from *int
								for j := i + 1; j < len(versions); j++ {
									if !versions[j].Unsaved {
										id := versions[j].ID
										from = &id
										break
									}
								}
								historyRow(app, m, e, v, from, latest, sz)
							}
						})
					})
				})
			})
		})
	})
}

func historyRow(app *state.App, m *Model, e *docEntry, version DocVersion, from *int, latest bool, sz theme.TypeScale) {
	cs := e.history.changes[version.ID]
	if cs == nil {
		cs = &changeState{}
		e.history.changes[version.ID] = cs
	}
	restorable := !latest && version.Rev != nil && !version.Unsaved
	chevron := "chevron-right"
	if cs.open {
		chevron = "chevron-down"
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Radius(6),
	).Children(func() {
		row := ui.ButtonBase().Key(fmt.Sprintf("doc-version-%d", version.ID)).Role(ui.RoleButton).
			Label(func() string { return authorName(version.By) + " " + versionNote(version) }).
			OnClick(func() {
				cs.open = !cs.open
				cs.seen = true
				if cs.open {
					m.loadChanges(e, version, from)
				}
				e.bump()
			}).Style(
			s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Gap(6), s.Align(s.Center), s.Justify(s.Start),
			s.Cursor(s.CursorPointer), s.Background(s.Transparent), s.BorderWidth(0),
		)
		row.Children(func() {
			icons.Icon(chevron).Style(
				s.Width(12), s.Height(12),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(6)).Children(func() {
				ui.Text(func() string { return authorName(version.By) }).Style(s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Text(func() string { return versionNote(version) }).Style(s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			})
			ui.Text(func() string {
				prefix := ""
				if latest {
					prefix = tr("docs.current") + " · "
				}
				return prefix + ageOf(version.At)
			}).Style(s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.Show(func() bool { e.rev.Get(); return cs.open }, func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(4, 8, 8, 8), s.Gap(6)).Children(func() {
				showSession := version.By.Kind == "session" && version.By.TaskID != "" && version.By.TaskID != e.taskID
				if restorable || showSession {
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
						if restorable {
							kit.Button(app, kit.ButtonProps{Key: fmt.Sprintf("doc-restore-%d", version.ID), Label: func() string { return tr("docs.restore") }, Height: 24, OnClick: func() { m.restoreVersion(e, version, false) }})
						}
						if showSession {
							id := version.By.TaskID
							kit.Button(app, kit.ButtonProps{Key: fmt.Sprintf("doc-open-session-%d", version.ID), Label: func() string { return tr("docs.openSession") }, Height: 24, OnClick: func() {
								m.app.Selected.Set(id)
								m.app.Page.Set("")
							}})
						}
					})
				}
				if version.Unsaved {
					editorui.PlaceholderLine(app, func() string { return tr("docs.notKept") })
					return
				}
				ui.Show(func() bool { return cs.loading && cs.data == nil }, func() {
					editorui.PendingRows(app, 3, 2, 0, 2, 0)
				}, func() {
					ui.Show(func() bool { return cs.failed && cs.data == nil }, func() {
						editorui.ErrorRow(app, func() string { return cs.err }, func() {
							m.loadChanges(e, version, from)
						}, fmt.Sprintf("doc-changes-retry-%d", version.ID), 2, 0, 2, 0)
					}, func() {
						data := cs.data
						if data == nil {
							return
						}
						if data.Patch == nil {
							editorui.PlaceholderLine(app, func() string { return tr("editor.tooDifferent") })
							return
						}
						editorui.PatchView(app, editorui.ParsePatch(*data.Patch))
					})
				})
			})
		}, func() {})
	})
}

// findRenamed follows a document that left its path because someone renamed it.
func (m *Model) findRenamed(e *docEntry) {
	if e.renameChecked {
		return
	}
	e.renameChecked = true
	taskID, name := e.taskID, e.name
	go func() {
		var out struct {
			Docs []ListedHistory `json:"docs"`
		}
		if kit.Call(m.app, callTimeout, "doc.history", map[string]any{"taskId": taskID}, &out) != nil {
			return
		}
		m.app.Post(func() {
			for _, doc := range out.Docs {
				if doc.Deleted || !slices.Contains(doc.Was, name) {
					continue
				}
				shown := m.active[taskID] == name && m.app.RightPanel.Peek() == "doc"
				m.followRename(taskID, name, doc.Name)
				if shown {
					m.openDoc(taskID, doc.Name, false)
				}
				return
			}
		})
	}()
}

func goneDocView(app *state.App, m *Model, e *docEntry) {
	list := m.listFor(e.taskID)
	if !list.loaded && !list.loading && !list.failed {
		m.loadList(e.taskID, false)
	}
	m.findRenamed(e)
	ui.Column().Style(s.Width(s.Fill), s.Padding(16), s.Gap(8), s.Align(s.Center)).Children(func() {
		editorui.PlaceholderLine(app, func() string { return tr("docs.gone") })
		ui.Dynamic(func() {
			list.rev.Get()
			for _, gone := range list.deleted {
				if gone.Name != e.name || gone.Text == nil {
					continue
				}
				g := gone
				kit.Button(app, kit.ButtonProps{Key: "doc-gone-restore", Label: func() string { return tr("docs.restoreDeleted") }, OnClick: func() { m.restoreDeleted(e.taskID, g) }})
				break
			}
		})
	})
}
