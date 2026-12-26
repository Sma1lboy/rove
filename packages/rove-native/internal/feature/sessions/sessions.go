package sessions

import (
	"fmt"
	"maps"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
	"rove-native/internal/theme"
)

type Look = statusdots.Look

const (
	LookWorking = statusdots.Working
	LookWaiting = statusdots.Waiting
	LookPaused  = statusdots.Paused
	LookError   = statusdots.Error
	LookDone    = statusdots.Done
	LookIdle    = statusdots.Idle
)

func LookOf(t bridge.TaskRow) Look {
	if s := t.RowStatus; s != nil {
		return statusdots.LookOf(s.Kind, s.Reason, s.AutoResumes)
	}
	switch t.Group {
	case "waiting-on-you":
		return LookWaiting
	case "working":
		return LookWorking
	case "landing", "ready-for-review":
		return LookDone
	}
	return LookIdle
}

func sessionType(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func View(app *state.App, reg *feature.Registry) {
	ctx := ui.Current()
	collapsed := ui.NewSignalFunc(decodeCollapsed(loadRailFile()), maps.Equal)
	engines := watchEngines(app)
	faces := watchBotAvatars(app)
	modes := initialModes(app)
	sortSig := ui.NewSignal(modes.sort)
	groupSig := ui.NewSignal(modes.group)
	userChanged := false
	ui.OnCleanup(watchRailPrefs(app, sortSig, groupSig, &userChanged))
	watchCollapsed(collapsed)
	canNewSession := false
	if reg != nil {
		_, canNewSession = reg.Page("new-session")
	}
	change := func(sort SortMode, group GroupMode) {
		changeModes(app, ctx, sortSig, groupSig, sort, group, &userChanged)
	}
	a := &actions{app: app, collapsed: collapsed}
	var items func() []Item
	shownProjects := func() (repos []string) {
		for _, it := range items() {
			if it.Kind == KindGroup && it.Repo != "" && !it.Bots && !it.Ungrouped {
				repos = append(repos, it.Repo)
			}
		}
		return repos
	}
	items = func() []Item {
		tasks := app.Tasks.Get()
		peekFolded := app.Prefs.Get().RailFoldShowsActive
		openID := ""
		if selected := app.Selected.Get(); selected != "" {
			for _, t := range tasks {
				if t.ID == selected && t.ParentTaskID != "" {
					openID = selected
					break
				}
			}
		}
		base := buildFold(tasks, nil, collapsed.Get(), sortSig.Get(), groupSig.Get(), peekFolded, openID)
		return withSplitPanes(base, app, reg)
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Box().Style(s.Height(4))
		recapSection(app)
		list := ui.List(items, func(it Item) string { return it.Key }, func(it Item, _ ui.ListRow) {
			if it.Kind == KindGroup {
				groupRow(app, reg, it, collapsed, canNewSession, change, shownProjects)
				return
			}
			if it.Kind == KindPane {
				paneRow(app, it, reg, sessionType(app))
				return
			}
			taskRow(app, reg, ctx, it, collapsed, engines, faces, a)
		}).EstimatedRowHeight(32).Overscan(4).Label(func() string { return i18n.T("sessions.listLabel") }).Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		).Scrollbars(false).Children(func() {
			ui.Show(func() bool { return app.Loaded.Get() }, func() {
				ui.Text(func() string { return i18n.T("sessions.empty") }).Style(
					s.FontSize(sessionType(app).Meta()), s.Padding(12, 8),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}, func() {})
		})
		keys.SetFocusTarget(app, keys.SurfaceSidebar, func() {
			list.Focus()
		})
	})
}

func groupLabel(mode GroupMode) string {
	switch mode {
	case GroupState:
		return i18n.T("sessions.groupState")
	case GroupLatest:
		return i18n.T("sessions.groupLatest")
	default:
		return i18n.T("sessions.groupProject")
	}
}

func sortLabel(mode SortMode) string {
	switch mode {
	case SortActivity:
		return i18n.T("sessions.sortActivity")
	case SortAttention:
		return i18n.T("sessions.sortAttention")
	case SortName:
		return i18n.T("sessions.sortName")
	case SortDefault:
		return i18n.T("sessions.sortDefault")
	default:
		return i18n.T("sessions.sortRecent")
	}
}

func groupRow(app *state.App, reg *feature.Registry, it Item, collapsed *ui.Signal[map[string]bool], canNewSession bool, change func(SortMode, GroupMode), shown func() []string) {
	group := it.Group
	sz := sessionType(app)
	hovered := ui.NewSignal(false)
	menuOpen := ui.NewSignal(false)
	toggle := func() {
		collapsed.Update(func(m map[string]bool) map[string]bool {
			next := maps.Clone(m)
			if next == nil {
				next = map[string]bool{}
			}
			next[group] = !next[group]
			return next
		})
	}
	openLabel := func() {
		if it.Bots && reg != nil {
			if _, ok := reg.Page("bots"); ok {
				app.Page.Set("bots")
				return
			}
		}
		if !it.Bots && !it.Ungrouped && it.Repo != "" && reg != nil {
			if _, ok := reg.Page("sessions"); ok {
				OpenProject(app, it.Repo)
				return
			}
		}
		toggle()
	}
	hoverBg := func() s.Color {
		if hovered.Get() {
			return app.Palette.Get().Hover
		}
		return s.Transparent
	}
	iconColor := func() s.Color {
		p := app.Palette.Get()
		if hovered.Get() {
			return p.Ink
		}
		return p.Muted
	}
	row := ui.Box()
	switch {
	case it.Ungrouped:
		row.ContextMenu(ungroupedMenu(app))
	case !it.Bots && it.Repo != "":
		row.ContextMenu(projectMenu(app, it.Repo, it.Label, shown))
	}
	row.Style(
		s.Height(float32(it.Height)), s.Padding(0),
		s.PaddingTop(float32(it.Top)), s.PaddingBottom(4), s.PaddingLeft(8), s.PaddingRight(8),
		s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(openLabel).Key("group:" + group).Role(ui.RoleButton).
		Label(it.Label).Expanded(func() bool { return !collapsed.Get()[group] }).Children(func() {
		ui.Row().Style(s.Height(20), s.Width(s.Fill), s.Padding(0, 8), s.Gap(0), s.Align(s.Center)).Children(func() {
			ui.Box().Style(s.Shrink(1), s.MinWidth(0), s.Cursor(s.CursorPointer)).
				OnClick(openLabel).Key("group-name:" + group).Role(ui.RoleButton).Label(it.Label).Children(func() {
				ui.Text(it.Label).Style(
					s.FontSize(sz.Meta()), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.Shrink(1), s.MinWidth(0),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Ink
						}
						return p.Subtle
					}),
				)
			})
			ui.Box().Style(s.Width(16), s.Height(20), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer)).
				OnClick(toggle).Key("group-toggle:" + group).Role(ui.RoleButton).
				Label(func() string {
					if collapsed.Get()[group] {
						return i18n.T("sessions.expandGroup")
					}
					return i18n.T("sessions.collapseGroup")
				}).Expanded(func() bool { return !collapsed.Get()[group] }).Children(func() {
				ui.Show(func() bool { return collapsed.Get()[group] }, func() {
					icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				}, func() {
					icons.Icon("chevron-down").Style(
						s.Width(12), s.Height(12),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						s.Opacity(func() float32 {
							if hovered.Get() {
								return 1
							}
							return 0
						}),
					)
				})
			})
			ui.Box().Style(s.Grow(1))
			ui.Row().Style(s.Gap(0), s.Align(s.Center), s.MarginRight(-4)).Children(func() {
				visible := func() float32 {
					if hovered.Get() || menuOpen.Get() {
						return 1
					}
					return 0
				}
				filter := ui.Box().Style(
					s.Width(20), s.Height(20), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer), s.Background(hoverBg),
					s.Opacity(visible),
				).PopoverMenuButton(func(m *ui.Menu) {
					m.Submenu(i18n.T("sessions.groupBy"), func(m *ui.Menu) {
						for _, mode := range groupOrder {
							md := mode
							m.Item(groupLabel(md)).Checked(modesFor(app).group == md).OnClick(func() {
								change("", md)
							})
						}
					})
					m.Submenu(i18n.T("sessions.sortBy"), func(m *ui.Menu) {
						for _, mode := range sortOrder {
							md := mode
							m.Item(sortLabel(md)).Checked(modesFor(app).sort == md).OnClick(func() {
								change(md, "")
							})
						}
					})
				}, ui.PopoverMenuButtonOptions{Open: menuOpen})
				filter.Key("group-view:" + group).Role(ui.RoleButton).Label(func() string { return i18n.T("sessions.viewTitle") }).
					Tooltip(func() string { return i18n.T("sessions.viewTitle") }).Children(func() {
					icons.Icon("filter").Style(s.Width(16), s.Height(16), s.TextColor(iconColor))
				})
				if it.CanAdd && canNewSession {
					ui.Box().Style(
						s.Width(20), s.Height(20), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
						s.Cursor(s.CursorPointer), s.Background(hoverBg),
						s.Opacity(visible),
					).OnClick(func() {
						feature.OpenNewSession(app, state.NewSessionSeed{Repo: it.Repo, Ungrouped: it.Ungrouped})
					}).
						Key("group-add:" + group).Role(ui.RoleButton).
						Label(func() string { return i18n.T("sessions.newTask") }).
						Tooltip(func() string { return i18n.T("sessions.newTask") }).Children(func() {
						icons.Icon("add").Style(s.Width(16), s.Height(16), s.TextColor(iconColor))
					})
				}
			})
		})
	})
}

func taskRow(app *state.App, reg *feature.Registry, ctx *ui.Context, it Item, collapsed *ui.Signal[map[string]bool], engines *ui.Signal[engineIcons], faces *ui.Signal[botFaces], a *actions) {
	sz := sessionType(app)
	find := func() (bridge.TaskRow, bool) {
		for _, t := range app.Tasks.Get() {
			if t.ID == it.ID {
				return t, true
			}
		}
		return bridge.TaskRow{}, false
	}
	findPeek := func() (bridge.TaskRow, bool) {
		for _, t := range app.Tasks.Peek() {
			if t.ID == it.ID {
				return t, true
			}
		}
		return bridge.TaskRow{}, false
	}
	namePeek := func() string {
		if t, ok := findPeek(); ok {
			return t.Name()
		}
		return ""
	}
	name := func() string {
		if t, ok := find(); ok {
			return t.Name()
		}
		return ""
	}
	lookPeek := func() Look {
		if t, ok := findPeek(); ok {
			return LookOf(t)
		}
		return LookIdle
	}
	running := func() bool {
		t, ok := find()
		return ok && t.RowStatus != nil && t.RowStatus.Kind == "running"
	}
	runningPeek := func() bool {
		t, ok := findPeek()
		return ok && t.RowStatus != nil && t.RowStatus.Kind == "running"
	}
	sincePeek := func() float64 {
		if t, ok := findPeek(); ok && t.RowStatus != nil {
			return t.RowStatus.Since
		}
		return 0
	}
	selected := func() bool { return app.Page.Get() == "" && app.Selected.Get() == it.ID }
	hovered := ui.NewSignal(false)
	rowH := float32(it.Height)
	ui.Box().Style(s.Height(rowH), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(rowH), s.Radius(8), s.Padding(0, 6, 0, 8), s.Gap(8), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if selected() {
					return p.Menu
				}
				if hovered.Get() {
					return p.Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).ContextMenu(taskMenu(app, reg, a, it)).
			OnClick(func() {
				app.Select(it.ID)
				keys.FocusSurface(app, keys.SurfaceSidebar)
			}).
			Key("session:" + it.ID).Role(ui.RoleButton).Label(name).
			Description(func() string {
				t, ok := find()
				if !ok {
					return ""
				}
				parts := []string{statusLabel(LookOf(t))}
				if isBotRow(t) {
					if line := botLineOf(t, LookOf(t)); line.Text != "" {
						parts = append(parts, line.Text)
					}
					if line := botLineOf(t, LookOf(t)); line.Unread {
						parts = append(parts, i18n.T("sessions.unread"))
					}
				}
				return strings.Join(parts, " · ")
			}).Children(func() {
			if it.Guides != "" {
				guides(app, it.Guides, it.Height)
			}
			ui.Dynamic(func() {
				iconsMap := engines.Get()
				facesMap := faces.Get()
				t, ok := find()
				if !ok {
					engineBadge(app, iconsMap, nil, true)
					return
				}
				switch {
				case isBotRow(t):
					botAvatar(app, facesMap, t, LookOf(t))
				case isConversationRow(t):
					botAvatarSmall(app, facesMap, t)
				default:
					engineBadge(app, iconsMap, t.Engine, t.Engine == nil || t.Engine.ID == "")
				}
			})
			isBot := func() bool {
				t, ok := find()
				return ok && isBotRow(t)
			}
			ui.Show(isBot, func() {
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(0)).Children(func() {
					rowTitle(app, ctx, sz, name, namePeek, running, runningPeek, false)
					ui.Dynamic(func() {
						t, ok := find()
						if !ok {
							return
						}
						line := botLineOf(t, LookOf(t))
						if line.Text == "" && line.Trouble == "" {
							ui.Box()
							return
						}
						ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
							if line.Trouble != "" {
								icons.Icon("alert-triangle").Style(
									s.Width(12), s.Height(12), s.NoShrink(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
								)
							}
							ui.Text(line.Text).Style(
								s.FontSize(sz.Meta()), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
								s.TextColor(func() s.Color {
									p := app.Palette.Get()
									if line.Kind == "working" {
										return p.Accent
									}
									return p.Subtle
								}),
							)
						})
					})
				})
			}, func() {
				rowTitle(app, ctx, sz, name, namePeek, running, runningPeek, true)
			})
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				if it.Level > MaxRowDepth {
					ui.Text(fmt.Sprintf("%d", it.Level)).Style(
						s.FontSize(sz.Meta()),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				if it.ChildCount > 0 {
					foldToggle(app, it, collapsed, hovered)
				}
				ui.Show(func() bool {
					t, ok := find()
					return ok && t.Pinned && !isBotRow(t)
				}, func() {
					icons.Icon("pin").Style(s.Width(17), s.Height(17), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}, func() {})
				ui.Show(isBot, func() {
					ui.Show(func() bool {
						t, ok := find()
						return ok && botUnread(t)
					}, func() {
						ui.Box().Style(
							s.Width(8), s.Height(8), s.Radius(4),
							s.Background(func() s.Color { return app.Palette.Get().Error }),
						).Label(func() string { return i18n.T("sessions.unread") })
					}, func() {})
				}, func() {
					statusdots.View(app, ctx, lookPeek, sincePeek, 11, 3, 1)
				})
			})
		})
	})
}

func rowTitle(app *state.App, ctx *ui.Context, sz theme.TypeScale, name func() string, namePeek func() string, running func() bool, runningPeek func() bool, grow bool) {
	ui.Show(running, func() {
		shimmer := ui.Box().Style(
			s.Height(20),
			s.TextColor(func() s.Color {
				_ = name()
				_ = running()
				return app.Palette.Get().Ink
			}),
		)
		if grow {
			shimmer.Style(s.Grow(1), s.MinWidth(0))
		} else {
			shimmer.Style(s.MaxWidth(s.Percent(100)))
		}
		shimmer.Draw(func(p *ui.Painter, r ui.Rect) {
			text := namePeek()
			if text == "" {
				return
			}
			attrs := s.Of(s.FontSize(sz.Title()), s.SingleLine(true))
			layout := p.ShapeText(text, attrs, r.W)
			y := r.Y + (r.H-layout.Height)/2
			pal := app.Palette.Peek()
			ink, accent := pal.Ink, pal.Accent
			if p.ReduceMotion() || (ctx != nil && ctx.WindowHidden().Peek()) || r.Intersect(p.Visible()).Empty() {
				p.Text(layout, r.X, y, ink)
				return
			}
			nowMs := p.Now().UnixMilli()
			phase := float64(nowMs%2200) / 2200.0
			center := 1.15 - phase*1.3
			total := utf8.RuneCountInString(text)
			if total < 1 {
				total = 1
			}
			p.TextColored(layout, r.X, y, ink, func(cluster int) (s.Color, bool) {
				pos := float64(cluster) / float64(total-1+max(1-int(total/2), 0))
				if pos > 1 {
					pos = 1
				}
				d := math.Abs(pos - center)
				if d > 0.12 {
					return ink, false
				}
				mix := float32(1 - d/0.12)
				return ink.Mix(accent, mix), true
			})
			next := 80 - (nowMs % 80)
			if next <= 0 {
				next = 80
			}
			p.RepaintAfter(time.Duration(next) * time.Millisecond)
		})
	}, func() {
		if grow {
			ui.Text(name).Style(
				s.FontSize(sz.Title()), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		ui.Text(name).Style(
			s.FontSize(sz.Title()), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func guides(app *state.App, spec string, height int) {
	ui.Row().Style(s.Height(float32(height)), s.Gap(0), s.MarginRight(-4)).Children(func() {
		for i := 0; i < len(spec); i++ {
			kind := spec[i]
			ui.Box().Style(s.Width(12), s.Height(float32(height)), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
				color := app.Palette.Peek().LineActive
				if kind == 'b' {
					return
				}
				h := r.H
				mid := h / 2
				if kind == 'e' {
					p.Fill(ui.Rect{X: r.X + 4, Y: r.Y, W: 1, H: max(0, mid-2)}, color, 0)
					p.Fill(ui.Rect{X: r.X + 4, Y: r.Y + mid - 2, W: 1, H: 1}, color, 0)
					p.Fill(ui.Rect{X: r.X + 5, Y: r.Y + mid - 1, W: 1, H: 1}, color, 0)
					p.Fill(ui.Rect{X: r.X + 6, Y: r.Y + mid - 1, W: 6, H: 1}, color, 0)
					return
				}
				p.Fill(ui.Rect{X: r.X + 4, Y: r.Y, W: 1, H: h}, color, 0)
			})
		}
	})
}

func foldToggle(app *state.App, it Item, collapsed *ui.Signal[map[string]bool], rowHover *ui.Signal[bool]) {
	folded := func() bool {
		if v, set := collapsed.Get()[FoldKey(it.ID)]; set {
			return v
		}
		return it.Collapsed
	}
	hovered := ui.NewSignal(false)
	foldColor := func() s.Color {
		p := app.Palette.Get()
		if hovered.Get() || rowHover.Get() {
			return p.Ink
		}
		return p.Muted
	}
	ui.Box().Style(
		s.Width(24), s.Height(24), s.MarginLeft(-4), s.MarginRight(-4),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(func() { setFold(collapsed, it.ID, !folded()) }).
		Key("fold:" + it.ID).Role(ui.RoleButton).
		Label(func() string {
			if folded() {
				return i18n.T("sessions.expandChildren")
			}
			return i18n.T("sessions.collapseChildren")
		}).Expanded(func() bool { return !folded() }).Children(func() {
		ui.Show(folded, func() {
			ui.Row().Style(s.Gap(2), s.Align(s.Center)).Children(func() {
				ui.Text(fmt.Sprintf("%d", it.ChildCount)).Style(s.Font("monospace"), s.FontSize(sessionType(app).Meta()), s.TextColor(foldColor))
				icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(foldColor))
			})
		}, func() {
			icons.Icon("chevron-down").Style(
				s.Width(12), s.Height(12), s.TextColor(foldColor),
				s.Opacity(func() float32 {
					if rowHover.Get() || hovered.Get() {
						return 1
					}
					return 0
				}),
			)
		})
	})
}

func avatarPose(pose BotPose) avatar.Pose {
	switch pose {
	case BotWorking:
		return avatar.Working
	case BotWaiting:
		return avatar.Waiting
	case BotDone:
		return avatar.Done
	case BotFailed:
		return avatar.Failed
	case BotAsleep:
		return avatar.Asleep
	default:
		return avatar.Idle
	}
}

func botAvatar(app *state.App, faces botFaces, task bridge.TaskRow, look Look) {
	pose := botPose(task, look)
	img, own := avatarImage(faces, task.ID, pose)
	ui.Box().Style(s.Width(32), s.Height(32), s.NoShrink(true)).Children(func() {
		if img != nil {
			src := img
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(32), s.Height(32))
		} else {
			face := faces[task.ID]
			avatar.View(avatar.Props{
				Repo:  task.Repo,
				Look:  face.look,
				Pose:  avatarPose(pose),
				Size:  32,
				Ring:  app.Palette.Peek().Sidebar,
				Still: true,
			})
		}
		showBadge := pose != BotIdle && !own && (img != nil || pose == BotWaiting || pose == BotFailed)
		if showBadge {
			botBadge(app, pose)
		}
	})
}

func botAvatarSmall(app *state.App, faces botFaces, task bridge.TaskRow) {
	id := task.ID
	if isConversationRow(task) && task.ParentTaskID != "" {
		id = task.ParentTaskID
	}
	img, _ := avatarImage(faces, id, BotIdle)
	ui.Box().Style(
		s.Width(18), s.Height(18), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.MarginLeft(-1), s.MarginRight(-1),
	).Children(func() {
		if img != nil {
			src := img
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(18), s.Height(18))
		} else {
			face := faces[id]
			avatar.View(avatar.Props{
				Repo:  task.Repo,
				Look:  face.look,
				Pose:  avatar.Idle,
				Size:  18,
				Ring:  app.Palette.Peek().Sidebar,
				Still: true,
			})
		}
	})
}

func botBadge(app *state.App, pose BotPose) {
	icon := "check"
	switch pose {
	case BotWorking:
		icon = "device-laptop"
	case BotWaiting:
		icon = "question-mark"
	case BotDone:
		icon = "check"
	case BotFailed:
		icon = "exclamation-mark"
	case BotAsleep:
		icon = "zzz"
	}
	ui.Box().Style(
		s.Position(s.Absolute), s.Top(-1), s.Right(-1), s.Width(12), s.Height(12), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			switch pose {
			case BotWaiting:
				return p.Warning
			case BotDone:
				return p.Success
			case BotFailed:
				return p.Error
			default:
				return p.Muted
			}
		}),
	).Children(func() {
		icons.Icon(icon).Style(
			s.Width(8), s.Height(8),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		)
	})
}
