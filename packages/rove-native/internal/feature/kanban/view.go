package kanban

import (
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/icons"
	"rove-native/internal/mods"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if app.Page.Peek() == "kanban" {
		go m.Enter()
	}
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = mods.Installed(app, "kanban")
		_ = m.Boards.Get()
		_ = m.BoardsLoaded.Get()
		_ = m.Stale.Get()
		_ = m.ActiveRepo.Get()
		_ = m.Selected.Get()
		_ = m.Engines.Get()
		_ = m.Preferred.Get()
		_ = m.DrawerOpen.Get()
		_ = m.DrawerCreate.Get()
		_ = m.DrawerIssue.Get()
		_ = m.DrawerErr.Get()
		_ = m.DrawerBusy.Get()
		_ = m.FormTitle.Get()
		_ = m.FormBody.Get()
		_ = m.FormStatus.Get()
		_ = m.FormEngine.Get()
		_ = m.FormPlacement.Get()
		_ = m.FormJump.Get()
		_ = m.Events.Get()
		_ = m.EventsFor.Get()
		_ = m.EventsLoaded.Get()
		_ = m.EventsErr.Get()
		_ = m.DeleteOpen.Get()
		_ = m.DeleteIssue.Get()
		_ = app.Tasks.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			header(app, m)
			body(app, m)
		})
	})
	drawerDialog(app, m)
	deleteDialog(app, m)
	shortcuts(app, m)
}

func header(app *state.App, m *Model) {
	board, _ := m.ActiveBoard()
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(10), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18nT("kanban.title") }).Style(
			s.FontSize(typeScale(app).Display), s.FontWeight(s.Bold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if board != nil && len(board.Issues) == 0 && board.ReadError == "" {
			ui.Text(func() string { return i18nT("kanban.empty") }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Box().Style(s.Grow(1))
		if board != nil {
			repoPicker(app, m)
		}
		primaryButton(app, "kanban-new", func() string { return i18nT("kanban.newCard") }, func() bool {
			return board == nil
		}, m.OpenCreate)
	})
}

func repoPicker(app *state.App, m *Model) {
	boards := m.Boards.Get()
	if len(boards) <= 1 {
		return
	}
	board, _ := m.ActiveBoard()
	open := ui.NewSignal(false)
	ui.Box().Style(
		s.Padding(5, 10), s.Radius(8), s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).PopoverMenuButton(func(mu *ui.Menu) {
		for _, b := range boards {
			b := b
			item := mu.Item(baseName(b.RepoRoot))
			if board != nil && b.RepoRoot == board.RepoRoot {
				item.Checked(true)
			}
			item.OnClick(func() { m.SetActiveRepo(b.RepoRoot) })
		}
	}, ui.PopoverMenuButtonOptions{Open: open}).Key("kanban-repo").Role(ui.RoleButton).Label(func() string {
		if board != nil {
			return baseName(board.RepoRoot)
		}
		return ""
	}).Children(func() {
		ui.Row().Style(s.Gap(5), s.Align(s.Center)).Children(func() {
			ui.Text(func() string {
				if board != nil {
					return baseName(board.RepoRoot)
				}
				return ""
			}).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
	})
}

func body(app *state.App, m *Model) {
	if !mods.Installed(app, "kanban") {
		emptyNote(app, fill("kanban.pageOff", "name", i18nP("kanban.title")))
		return
	}
	if !m.BoardsLoaded.Get() {
		pendingCards(app)
		return
	}
	board, _ := m.ActiveBoard()
	if board == nil {
		emptyNote(app, i18nP("kanban.noRepos"))
		return
	}
	if board.ReadError != "" {
		ui.Row().Style(s.Width(s.Fill), s.Padding(18, 24), s.Gap(10), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return fill("kanban.readFailed", "error", board.ReadError) }).Style(
				s.FontSize(typeScale(app).Body), s.Grow(1), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			linkButton(app, "kanban-retry", func() string { return i18nT("issues.reload") }, m.loadBoards, app.Palette.Get().Accent)
		})
		return
	}
	group := m.TaskGroupMap()
	exists := m.TaskExistsMap()
	cols := ColumnsFor(*board, group, exists)
	if m.Stale.Get() {
		ui.Text(func() string { return i18nT("usage.stale") }).Style(
			s.FontSize(typeScale(app).Meta), s.Padding(6, 24), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Grow(1), s.MinHeight(0), s.Gap(12), s.Padding(12, 24, 16, 24), s.Align(s.Start),
	).Children(func() {
		for _, col := range cols {
			columnView(app, m, board, col, group)
		}
	})
}

func columnView(app *state.App, m *Model, board *Board, col Column, group map[string]string) {
	hovered := ui.NewSignal(false)
	ui.Column().Style(
		s.Grow(1), s.MinWidth(190), s.Padding(10), s.Radius(10), s.Gap(8),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.AccentSoft
			}
			return p.Sidebar
		}),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().LineFaint
		}),
	).OnDrop(func(v DragCard, at ui.Point) {
		m.DropIssue(v.ID, col.Key)
	}).OnDragOver(func(v DragCard, over bool) {
		hovered.Set(over)
	}).Key("kanban-lane:" + col.Key).Label(func() string {
		return i18nT("kanban.column." + col.Key)
	}).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Box().Style(s.Width(8), s.Height(8), s.Radius(4), s.Background(laneColor(app, col.Key)))
			ui.Text(func() string { return i18nT("kanban.column." + col.Key) }).Style(
				s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(strconv.Itoa(len(col.Issues)+col.Hidden)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if col.Attention > 0 {
				ui.Text(func() string {
					return fill("kanban.attention", "count", strconv.Itoa(col.Attention))
				}).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Warning }))
			}
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			for _, issue := range col.Issues {
				cardView(app, m, board, col.Key, issue, group)
			}
			if len(col.Issues) == 0 && col.Hidden == 0 {
				ui.Text(func() string { return i18nT("kanban.columnEmpty") }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(6, 4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
			if col.Hidden > 0 {
				ui.Text(func() string { return fill("kanban.more", "count", strconv.Itoa(col.Hidden)) }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(4, 4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
	})
}

func laneColor(app *state.App, key string) s.Color {
	pal := app.Palette.Get()
	switch key {
	case "in_progress":
		return pal.Accent
	case "parked":
		return pal.Warning
	case "done":
		return pal.Success
	}
	return pal.Subtle
}

type cardBadge struct {
	Label string
	Tone  s.Color
}

func badgeFor(app *state.App, issue Issue, column string, group map[string]string) *cardBadge {
	if issue.TaskID == "" || (column != "in_progress" && column != "parked") {
		return nil
	}
	g := group[issue.TaskID]
	pal := app.Palette.Get()
	switch g {
	case "waiting-on-you":
		return &cardBadge{Label: i18nP("kanban.waitingOnYou"), Tone: pal.Error}
	case "landing":
		return &cardBadge{Label: i18nP("kanban.landing"), Tone: pal.Success}
	case "ready-for-review":
		return &cardBadge{Label: i18nP("kanban.readyForReview"), Tone: pal.Ink}
	case "working":
		return &cardBadge{Label: i18nP("kanban.working"), Tone: pal.Accent}
	}
	return nil
}

func cardView(app *state.App, m *Model, board *Board, column string, issue Issue, group map[string]string) {
	selected := m.Selected.Get() == issue.ID
	badge := badgeFor(app, issue, column, group)
	item := issue
	pal := app.Palette.Get()
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10), s.Radius(8), s.Gap(4), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if selected {
				return p.Surface
			}
			return p.Sidebar
		}),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if selected {
				return p.Accent
			}
			if badge != nil && badge.Tone == p.Error {
				return p.Error.Alpha(0.55)
			}
			return p.LineFaint
		}),
	).Drag(DragCard{ID: issue.ID}).DragLook(s.Opacity(1), s.Background(pal.Surface), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(pal.Accent)).OnClick(func() {
		if selected {
			m.OpenDetail(item)
		} else {
			m.Select(item.ID)
		}
	}).ContextMenu(func(mu *ui.Menu) {
		m.Select(item.ID)
		for _, status := range []string{"open", "doing", "hold", "done"} {
			if status == item.Status {
				continue
			}
			st := status
			label := fill("kanban.menu.setStatus", "status", i18nP("kanban.status."+st))
			mu.Item(label).OnClick(func() {
				target := "backlog"
				switch st {
				case "doing":
					target = "in_progress"
				case "hold":
					target = "parked"
				case "done":
					target = "done"
				}
				m.DropIssue(item.ID, target)
			})
		}
		mu.Separator()
		mu.Item(i18nP("kanban.deleteIssue")).Danger().OnClick(func() { m.RequestDelete(&item) })
	}).Key("kanban-card:" + strconv.Itoa(issue.ID)).Role(ui.RoleButton).Label(func() string { return issue.Title }).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Start)).Children(func() {
			ui.Text(func() string { return item.Title }).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.Wrap(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if column == "done" {
						return p.Muted
					}
					return p.Ink
				}),
			)
			ui.Text("#"+strconv.Itoa(item.ID)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		if body := strings.TrimSpace(item.Body); body != "" {
			txt := ui.Text(func() string { return body }).Style(
				s.FontSize(typeScale(app).Meta), s.LineHeight(1.4), s.Wrap(true), s.MaxLines(3),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			_ = txt
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return item.Created }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if badge != nil {
				ui.Text(func() string { return badge.Label }).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return badge.Tone }),
				)
			}
		})
	})
	_ = board
}

func drawerDialog(app *state.App, m *Model) {
	ui.Dialog(m.DrawerOpen, func(panel ui.Element) {
		panel = panel.OnFileDrop(func(files []string) { m.AttachPaths(files) })
		ui.Dynamic(func() {
			_ = m.DrawerCreate.Get()
			_ = m.DrawerIssue.Get()
			_ = m.DrawerErr.Get()
			_ = m.DrawerBusy.Get()
			_ = m.Uploading.Get()
			_ = m.FormTitle.Get()
			_ = m.FormBody.Get()
			_ = m.FormStatus.Get()
			_ = m.FormEngine.Get()
			_ = m.FormPlacement.Get()
			_ = m.FormJump.Get()
			_ = m.Engines.Get()
			_ = m.Events.Get()
			_ = m.EventsFor.Get()
			_ = m.EventsLoaded.Get()
			_ = m.EventsErr.Get()
			create := m.DrawerCreate.Get()
			panel.Label(func() string {
				if m.DrawerCreate.Get() {
					return i18nT("kanban.newCard")
				}
				if ptr := m.DrawerIssue.Get(); ptr != nil {
					return "#" + strconv.Itoa(ptr.ID)
				}
				return ""
			}).Style(
				s.Width(640), s.MaxWidth(s.Percent(94)), s.Height(700), s.MaxHeight(s.Percent(92)),
				s.Padding(18, 20), s.Gap(12), s.Radius(12),
				s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string {
					if m.DrawerCreate.Get() {
						return i18nT("kanban.newCard")
					}
					if ptr := m.DrawerIssue.Get(); ptr != nil {
						return "#" + strconv.Itoa(ptr.ID)
					}
					return ""
				}).Style(
					s.FontSize(typeScale(app).Display), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				iconButton(app, "kanban-form-close", "close", func() string { return i18nT("issues.close") }, func() bool {
					return m.DrawerBusy.Get()
				}, m.CloseDrawerRequest)
			})
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(10), s.Padding(0, 6, 0, 0)).Children(func() {
					if !create {
						if ptr := m.DrawerIssue.Get(); ptr != nil {
							ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
								ui.Text(func() string { return strings.ToUpper(i18nT("kanban.status." + m.FormStatus.Get())) }).Style(
									s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
									s.TextColor(func() s.Color { return statusTone(app, m.FormStatus.Get()) }),
								)
								ui.Text(func() string { return fill("kanban.detail.created", "date", ptr.Created) }).Style(
									s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
								)
								if ptr.TaskID != "" {
									ui.Text(func() string { return i18nT("kanban.detail.linked") }).Style(
										s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
									)
								}
							})
						}
					}
					fieldLabel(app, i18nP("kanban.detail.titleLabel"))
					ui.TextInput(m.FormTitle).MaxLength(300).OnChange(m.ClearComposerErr).Style(inputStyle(app)).Key("kanban-form-title").
						Label(func() string { return i18nT("kanban.detail.titleLabel") })
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
						fieldLabel(app, i18nP("kanban.detail.description"))
						ui.Text(func() string { return i18nP("kanban.detail.attachHint") }).Style(
							s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1), s.Align(s.End),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						if m.Uploading.Get() > 0 {
							ui.Text("…").Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
							)
						}
					})
					area := ui.TextArea(m.FormBody)
					area.Lines(6, 14).OnChange(m.ClearComposerErr)
					area.OnPaste(m.PasteIntoBody)
					area.Style(
						s.Width(s.Fill), s.MinHeight(150), s.MaxHeight(300), s.Padding(10, 12), s.Radius(8),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Focused(s.BorderColor(s.Palette.Focus)),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.FontSize(typeScale(app).Body), s.LineHeight(1.45),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					).Key("kanban-form-body").Label(func() string { return i18nT("kanban.detail.description") })
					if !create {
						fieldLabel(app, i18nP("kanban.detail.statusLabel"))
						ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
							for _, status := range []string{"open", "doing", "hold", "done"} {
								st := status
								active := m.FormStatus.Get() == st
								chip(app, "kanban-form-status:"+st, func() string { return i18nP("kanban.status." + st) }, active, func() bool {
									return m.DrawerBusy.Get()
								}, func() { m.SetFormStatus(st) })
							}
						})
					}
					ptr := m.DrawerIssue.Get()
					linked := ""
					if !create && ptr != nil {
						linked = ptr.TaskID
					}
					status := m.FormStatus.Get()
					startable := create || (linked == "" && status != "done")
					if startable {
						fieldLabel(app, i18nP("kanban.detail.engine"))
						ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
							engines := m.Engines.Get()
							if len(engines) == 0 {
								chip(app, "kanban-form-engine:default", func() string { return i18nP("kanban.engineDefault") }, true, nil, func() {})
							}
							for _, eng := range engines {
								e := eng
								active := m.FormEngine.Get() == e.ID
								label := e.Name
								if label == "" {
									label = e.ID
								}
								chip(app, "kanban-form-engine:"+e.ID, func() string { return label }, active, func() bool {
									return m.DrawerBusy.Get()
								}, func() { m.SetFormEngine(e.ID) })
							}
						})
						fieldLabel(app, i18nP("kanban.detail.workspace"))
						ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
							for _, place := range []string{"worktree", "project"} {
								pl := place
								active := m.FormPlacement.Get() == pl
								choiceRow(app, "kanban-form-placement:"+pl, func() string {
									return i18nP("kanban.detail.placement." + pl)
								}, active, func() bool { return m.DrawerBusy.Get() }, func() { m.SetFormPlacement(pl) })
							}
						})
						fieldLabel(app, i18nP("kanban.detail.jumpLabel"))
						ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
							for _, jump := range []string{"stay", "follow"} {
								j := jump
								active := (j == "follow") == m.FormJump.Get()
								chip(app, "kanban-form-jump:"+j, func() string { return i18nP("kanban.detail.jump." + j) }, active, func() bool {
									return m.DrawerBusy.Get()
								}, func() { m.FormJump.Update(func(bool) bool { return j == "follow" }) })
							}
						})
						legend := "kanban.detail.createLegend"
						if !create {
							legend = "kanban.detail.startLegend"
						}
						ui.Text(func() string { return i18nP(legend) }).Style(
							s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					} else if linked != "" {
						fieldLabel(app, i18nP("kanban.detail.sessionLabel"))
						ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
							primaryButton(app, "kanban-form-open", func() string { return i18nT("kanban.detail.openAction") }, func() bool {
								return m.DrawerBusy.Get()
							}, m.CommitDrawer)
							linkButton(app, "kanban-form-unlink", func() string { return i18nT("kanban.detail.unlinkAction") }, m.UnlinkDrawer, app.Palette.Get().Accent)
						})
						eventsFeed(app, m, linked)
						ui.Text(func() string { return i18nP("kanban.detail.openLegend") }).Style(
							s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					} else {
						ui.Text(func() string { return i18nP("kanban.detail.doneNote") }).Style(
							s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
					if errText := m.DrawerErr.Get(); errText != "" {
						ui.Text(func() string { return errText }).Style(
							s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
						)
					}
					ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center), s.Padding(6, 0, 0, 0)).Children(func() {
						ui.Box().Style(s.Grow(1))
						if create {
							linkButton(app, "kanban-form-save-only", func() string { return i18nT("kanban.storySave") }, m.SaveOnly, app.Palette.Get().Accent)
							primaryButton(app, "kanban-form-commit", func() string { return i18nT("kanban.storySaveStart") }, func() bool {
								return m.DrawerBusy.Get()
							}, m.CommitDrawer)
						} else if linked == "" && status != "done" {
							primaryButton(app, "kanban-form-commit", func() string { return i18nT("kanban.storyStart") }, func() bool {
								return m.DrawerBusy.Get()
							}, m.CommitDrawer)
						}
					})
				})
			})
		})
	})
	if m.DrawerOpen.Peek() {
		ui.Shortcut(ui.Cmd, ui.KeyS, func() {
			if m.DrawerCreate.Peek() && !m.DrawerBusy.Peek() {
				m.SaveOnly()
			}
		})
		ui.Shortcut(ui.Ctrl, ui.KeyEnter, func() {
			if !m.DrawerBusy.Peek() {
				m.CommitDrawer()
			}
		})
		ui.Shortcut(ui.Cmd, ui.KeyEnter, func() {
			if !m.DrawerBusy.Peek() {
				m.CommitDrawer()
			}
		})
	}
}

func eventsFeed(app *state.App, m *Model, taskID string) {
	fieldLabel(app, i18nP("kanban.detail.eventsLabel"))
	if m.EventsFor.Get() != taskID || !m.EventsLoaded.Get() {
		ui.Text(func() string { return i18nT("kanban.detail.eventsLoading") }).Style(
			s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		return
	}
	if m.EventsErr.Get() != "" {
		ui.Text(func() string { return i18nT("kanban.detail.eventsNone") }).Style(
			s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		return
	}
	events := m.Events.Get()
	if len(events) == 0 {
		ui.Text(func() string { return i18nT("kanban.detail.eventsNone") }).Style(
			s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(3)).Children(func() {
		for _, ev := range events {
			e := ev
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(relativeAge(e.At, float64(nowMillis()))).Style(
					s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.Width(38), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(e.Kind).Style(
					s.FontSize(typeScale(app).Meta), s.Font(theme.MonoFont), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if e.Tail != "" {
					ui.Text(e.Tail).Style(
						s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
		}
	})
}

func deleteDialog(app *state.App, m *Model) {
	ui.AlertDialog(m.DeleteOpen,
		func() string {
			if ptr := m.DeleteIssue.Get(); ptr != nil {
				return fill("kanban.confirmDelete.title", "id", strconv.Itoa(ptr.ID))
			}
			return i18nT("kanban.deleteIssue")
		},
		func() string {
			if ptr := m.DeleteIssue.Get(); ptr != nil {
				return fill("kanban.confirmDelete.body", "title", ptr.Title)
			}
			return ""
		},
		ui.AlertButton{Label: i18nP("kanban.cancel")},
		ui.AlertButton{Label: i18nP("kanban.deleteIssue"), Destructive: true, OnClick: m.ConfirmDelete},
	)
}

func shortcuts(app *state.App, m *Model) {
	blocked := func() bool { return m.DrawerOpen.Peek() || m.DeleteOpen.Peek() }
	ui.Shortcut(0, ui.KeyEscape, func() {
		if m.DeleteOpen.Peek() {
			m.DeleteOpen.Set(false)
			return
		}
		if m.DrawerOpen.Peek() {
			m.CloseDrawerRequest()
			return
		}
		app.Page.Set("")
	})
	if app.Page.Peek() != "kanban" {
		return
	}
	ui.Shortcut(0, ui.KeyTab, func() {
		if blocked() {
			return
		}
		m.cycleRepo(1)
	})
	ui.Shortcut(ui.Shift, ui.KeyTab, func() {
		if blocked() {
			return
		}
		m.cycleRepo(-1)
	})
	move := func(dir string) {
		if blocked() {
			return
		}
		board, _ := m.ActiveBoard()
		if board == nil {
			return
		}
		cols := ColumnsFor(*board, m.TaskGroupMap(), m.TaskExistsMap())
		next := MoveSelection(cols, m.Selected.Peek(), dir)
		if next != 0 {
			m.Select(next)
		}
	}
	ui.Shortcut(0, ui.KeyDown, func() { move("down") })
	ui.Shortcut(0, ui.KeyUp, func() { move("up") })
	ui.Shortcut(0, ui.KeyRight, func() { move("right") })
	ui.Shortcut(0, ui.KeyLeft, func() { move("left") })
	ui.Shortcut(0, ui.KeyJ, func() { move("down") })
	ui.Shortcut(0, ui.KeyK, func() { move("up") })
	ui.Shortcut(0, ui.KeyL, func() { move("right") })
	ui.Shortcut(0, ui.KeyH, func() { move("left") })
	ui.Shortcut(0, ui.KeyEnter, func() {
		if blocked() {
			return
		}
		if board, _ := m.ActiveBoard(); board != nil {
			for _, issue := range board.Issues {
				if issue.ID == m.Selected.Peek() {
					m.OpenDetail(issue)
					return
				}
			}
		}
	})
	ui.Shortcut(0, ui.KeyN, func() {
		if !blocked() {
			m.OpenCreate()
		}
	})
	ui.Shortcut(0, ui.KeyD, func() {
		if !blocked() {
			m.RequestDelete(nil)
		}
	})
	ui.Shortcut(0, ui.KeyR, func() {
		if !blocked() {
			m.loadBoards()
		}
	})
}

func (m *Model) cycleRepo(delta int) {
	boards := m.Boards.Peek()
	if len(boards) == 0 {
		return
	}
	cur := 0
	repo := m.ActiveRepo.Peek()
	for i, b := range boards {
		if b.RepoRoot == repo {
			cur = i
			break
		}
	}
	next := (cur + delta + len(boards)) % len(boards)
	m.SetActiveRepo(boards[next].RepoRoot)
}

func statusTone(app *state.App, status string) s.Color {
	pal := app.Palette.Get()
	switch status {
	case "done":
		return pal.Success
	case "hold":
		return pal.Warning
	case "doing":
		return pal.Accent
	}
	return pal.Muted
}

func fieldLabel(app *state.App, text string) {
	ui.Text(func() string { return text }).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func inputStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Height(34), s.Padding(0, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(typeScale(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func primaryButton(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(7, 14), s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if disabled != nil && disabled() {
				return p.Accent.Alpha(0.45)
			}
			if hovered.Get() {
				return p.AccentHover
			}
			return p.Accent
		}), s.Disabled(s.Opacity(0.6)),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled == nil || !disabled() {
			if onClick != nil {
				onClick()
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
	})
}

func linkButton(app *state.App, key string, label func() string, onClick func(), color s.Color) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(4, 6), s.Radius(6), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return color }))
	})
}

func iconButton(app *state.App, key, icon string, label func() string, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.Disabled(s.Opacity(0.4)),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled == nil || !disabled() {
			if onClick != nil {
				onClick()
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		icons.Icon(icon).Style(s.Width(15), s.Height(15), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}

func chip(app *state.App, key string, label func() string, active bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(4, 10), s.Radius(7), s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.Disabled(s.Opacity(0.5)),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled == nil || !disabled() {
			if onClick != nil {
				onClick()
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.Muted
		}))
	})
}

func choiceRow(app *state.App, key string, label func() string, active bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 10), s.Radius(8), s.Gap(8), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.LineFaint
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
		s.Disabled(s.Opacity(0.5)),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled == nil || !disabled() {
			if onClick != nil {
				onClick()
			}
		}
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Box().Style(
			s.Width(14), s.Height(14), s.Radius(7), s.BorderWidth(1),
			s.BorderColor(func() s.Color {
				if active {
					return app.Palette.Get().Accent
				}
				return app.Palette.Get().Line
			}),
			s.Background(func() s.Color {
				if active {
					return app.Palette.Get().Accent
				}
				return s.Transparent
			}),
		)
		ui.Text(label).Style(s.FontSize(typeScale(app).Meta), s.Grow(1), s.Wrap(true), s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Ink
			}
			return p.Muted
		}))
	})
}

func emptyNote(app *state.App, text string) {
	ui.Column().Style(s.Width(s.Fill), s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Padding(32)).Children(func() {
		ui.Text(func() string { return text }).Style(
			s.FontSize(typeScale(app).Body), s.Wrap(true), s.Align(s.Center),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func pendingCards(app *state.App) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Padding(12, 24)).Children(func() {
		for range 4 {
			ui.Column().Style(s.Grow(1), s.Gap(8), s.Padding(10), s.Radius(10),
				s.Background(func() s.Color { return app.Palette.Get().Sidebar })).Children(func() {
				ui.Box().Style(s.Width(s.Percent(40)), s.Height(14), s.Radius(5),
					s.Background(func() s.Color { return app.Palette.Get().Inset }))
				for range 3 {
					ui.Box().Style(s.Width(s.Fill), s.Height(64), s.Radius(8),
						s.Background(func() s.Color { return app.Palette.Get().Inset }))
				}
			})
		}
	})
}
