package bots

import (
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func groupMD(app *state.App) *markdown.Options {
	pal := app.Palettes.Peek()
	th := theme.MarkdownTheme(pal.Light, pal.Dark)
	th.FontSize = 13
	th.LineHeight = 1.5
	th.Text = s.LightDark(pal.Light.Ink, pal.Dark.Ink)
	th.Strong = th.Text
	th.Muted = s.LightDark(pal.Light.LineActive, pal.Dark.LineActive)
	th.Link = s.LightDark(pal.Light.Accent, pal.Dark.Accent)
	th.QuoteText = s.LightDark(pal.Light.Muted, pal.Dark.Muted)
	th.StrongWeight = s.Bold
	th.LinkWeight = 0
	th.LinkUnderline = true
	th.BlockSpacing = 8.0 / 13.0
	th.ItemSpacing = 2.0 / 13.0
	th.ListIndent = 24.0 / 13.0
	th.TableBorder = s.LightDark(pal.Light.Line, pal.Dark.Line)
	th.TableHeader = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBackground = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockPadding = 8.0 / 13.0
	th.CodeBlockRadius = 6
	return &markdown.Options{Theme: th}
}

func groupsTab(app *state.App, m *Model, p Payload, now float64) {
	_ = m.GroupsLoaded.Get()
	_ = m.GroupsErr.Get()
	_ = m.GroupList.Get()
	_ = m.GroupDeleteConfirm.Get()
	_ = m.Busy.Get()
	if !m.GroupsLoaded.Get() {
		ui.Text(func() string { return i18n.T("bots.loadingGroups") }).Style(
			s.FontSize(13), s.Padding(16, 4), s.TextColor(app.Palette.Get().Subtle),
		)
		return
	}
	if errText := m.GroupsErr.Get(); errText != "" {
		ui.Column().Style(s.Padding(16, 4), s.Gap(8), s.Align(s.Start)).Children(func() {
			errorLine(app, errText)
			kit.Link(app, "bots-groups-retry", kit.Fixed(i18n.T("bots.retry")), func() { m.refreshGroups() })
		})
	}
	if countCanGroup(p) < 2 {
		kit.Empty(app, kit.EmptyProps{Message: i18n.T("bots.needAnother"), Retry: func() { m.OpenNewForm() }, Key: "bots-retry"})
		return
	}
	term := strings.ToLower(strings.TrimSpace(m.Query.Peek()))
	groups := m.GroupList.Peek()
	var shown []BotGroup
	for _, g := range groups {
		if term == "" {
			shown = append(shown, g)
			continue
		}
		hay := strings.ToLower(g.Name)
		for _, mem := range g.Members {
			hay += " " + strings.ToLower(mem.Name) + " " + strings.ToLower(mem.Handle)
		}
		if strings.Contains(hay, term) {
			shown = append(shown, g)
		}
	}
	if len(shown) == 0 {
		msg := i18n.T("bots.noGroups")
		if term != "" {
			msg = i18n.T("bots.noGroupMatch")
		}
		kit.Empty(app, kit.EmptyProps{Message: msg})
		return
	}
	for _, g := range shown {
		groupRow(app, m, g, p, now)
	}
}

func (m *Model) QueryPeek() string { return m.Query.Peek() }

func memberTask(m *Model, member GroupMember) Task {
	for _, t := range m.Payload.Peek().Tasks {
		if t.ID == member.TaskID {
			return t
		}
	}
	return Task{ID: member.TaskID, Repo: "/bots/" + member.ID, Label: member.Name, Connector: "bot"}
}

func memberAvatar(app *state.App, m *Model, member GroupMember, size float32, working bool) ui.Element {
	task := memberTask(m, member)
	pose := "idle"
	if working {
		pose = "working"
	}
	if src, ok := m.avatarImage(task.ID, pose); ok {
		return ui.Box().Style(s.Width(size), s.Height(size)).Children(func() {
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(size), s.Height(size), s.Radius(size/2))
		})
	}
	if task.ParentTaskID != "" {
		if src, ok := m.avatarImage(task.ParentTaskID, pose); ok {
			return ui.Box().Style(s.Width(size), s.Height(size)).Children(func() {
				ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(size), s.Height(size), s.Radius(size/2))
			})
		}
	}
	props := avatar.Props{
		Repo:  task.Repo,
		Look:  m.Look(member.TaskID),
		Pose:  avatar.Idle,
		Size:  size,
		Ring:  app.Palette.Peek().Paper,
		Still: true,
	}
	if working {
		props.Pose = avatar.Working
	}
	if task.ID != "" {
		if look := m.Look(task.ID); !lookEmpty(look) {
			props.Look = look
		}
	}
	return avatar.View(props)
}

func groupFaces(app *state.App, m *Model, group BotGroup, size float32) {
	limit := len(group.Members)
	if limit > 4 {
		limit = 4
	}
	for _, mem := range group.Members[:limit] {
		ui.Box().Style(s.Width(size), s.Height(size)).Children(func() {
			memberAvatar(app, m, mem, size, false)
		})
	}
	if rest := len(group.Members) - limit; rest > 0 {
		ui.Text(fmt.Sprintf("+%d", rest)).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	}
}

func groupRow(app *state.App, m *Model, g BotGroup, p Payload, now float64) {
	hovered := ui.NewSignal(false)
	confirming := m.GroupDeleteConfirm.Get() == g.ID
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(64), s.Padding(6, 8), s.Gap(8), s.Radius(10), s.Align(s.Center),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Row().Style(
			s.Grow(1), s.MinWidth(0), s.MinHeight(52), s.Padding(0, 4), s.Gap(12), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
		).Key("group-row:" + g.ID).Role(ui.RoleButton).Label(g.Name).
			OnHover(hovered.Set).OnClick(func() { m.OpenGroup(g.ID) }).Children(func() {
			ui.Row().Style(s.Gap(2), s.Align(s.Center)).Children(func() {
				groupFaces(app, m, g, 28)
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(g.Name).Style(
						s.FontSize(14), s.FontWeight(s.Semibold), s.SingleLine(true),
						s.TextColor(app.Palette.Get().Ink),
					)
					if g.Writing {
						ui.Text(func() string { return i18n.T("bots.groupTyping") }).Style(
							s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
						)
					} else if g.Busy {
						ui.Text(func() string { return i18n.T("bots.groupWorking") }).Style(
							s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
						)
					}
				})
				line := fmt.Sprintf(i18n.T("bots.groupSub"), len(g.Members))
				if g.Last != "" {
					if g.LastBy != "" {
						line += " · " + g.LastBy + ": " + g.Last
					} else {
						line += " · " + g.Last
					}
				}
				ui.Text(line).Style(s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle))
			})
		})
		if confirming {
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18n.T("bots.dissolveAsk") }).Style(
					s.FontSize(12), s.TextColor(app.Palette.Get().Warning),
				)
				kit.Button(app, kit.ButtonProps{Key: "group-delete-confirm:" + g.ID, Label: kit.Fixed(i18n.T("bots.dissolve")), Tone: kit.Primary, Disabled: func() bool { return m.BusyPeek("group-delete:" + g.ID) }, OnClick: func() { m.DeleteGroup(g) }})
				kit.Link(app, "group-delete-cancel:"+g.ID, kit.Fixed(i18n.T("bots.cancel")), func() {
					m.GroupDeleteConfirm.Set("")
				})
			})
		} else {
			kit.IconButton(app, kit.IconButtonProps{Key: "group-edit:" + g.ID, Icon: "pencil", Label: kit.Fixed(i18n.T("bots.editGroup")), OnClick: func() { m.OpenGroupForm(g.ID) }})
			kit.IconButton(app, kit.IconButtonProps{Key: "group-delete:" + g.ID, Icon: "close", Label: kit.Fixed(i18n.T("bots.dissolve")), OnClick: func() {
				m.GroupDeleteConfirm.Set(g.ID)
			}})
		}
	})
	_ = p
	_ = now
}

func groupFormView(app *state.App, m *Model) {
	editing := m.GroupEditID.Peek() != ""
	title := i18n.T("bots.newGroup")
	if editing {
		title = i18n.T("bots.editGroup")
	}
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(8), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: "group-form-back", Icon: "chevron-left", Label: kit.Fixed(i18n.T("bots.back")), OnClick: func() { m.CloseGroupForm() }})
		ui.Text(title).Style(s.FontSize(14), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink))
	})
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(640), s.Padding(18, 24, 40, 24), s.Gap(12),
			).Children(func() {
				ui.Dynamic(func() {
					_ = m.Payload.Get()
					_ = m.GroupPickRev.Get()
					_ = m.Busy.Get()
					_ = m.LookRev.Get()
					_ = m.GroupErr.Get()
					p := m.Payload.Peek()
					count := m.PickCount()
					textInput(app, m.GroupName, "group-name", i18n.T("bots.groupName"), i18n.T("bots.groupName"), nil)
					ui.Text(func() string { return i18n.T("bots.ownerNote") }).Style(
						s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
					)
					ui.Text(fmt.Sprintf(i18n.T("bots.pickMembers"), count)).Style(
						s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
					)
					var bots []Task
					for _, t := range p.Tasks {
						if canGroup(t) {
							bots = append(bots, t)
						}
					}
					if len(bots) < 2 {
						ui.Text(func() string { return i18n.T("bots.needAnother") }).Style(
							s.FontSize(13), s.Wrap(true), s.TextColor(app.Palette.Get().Warning),
						)
					}
					for _, b := range bots {
						task := b
						picked := m.IsGroupPicked(task.ID)
						hovered := ui.NewSignal(false)
						disabled := !picked && count >= 6
						ui.Row().Style(
							s.Width(s.Fill), s.MinHeight(50), s.Padding(6, 8), s.Gap(10), s.Radius(8), s.Align(s.Center),
							s.Cursor(s.CursorPointer),
							s.Opacity(func() float32 {
								if disabled {
									return 0.5
								}
								return 1
							}),
							s.Background(func() s.Color {
								if picked {
									return app.Palette.Get().AccentSoft
								}
								if hovered.Get() {
									return app.Palette.Get().Hover
								}
								return s.Transparent
							}),
						).Key("group-pick:" + task.ID).Role(ui.RoleButton).Label(task.Name()).
							OnHover(hovered.Set).OnClick(func() {
							if disabled {
								return
							}
							m.ToggleGroupPick(task.ID)
						}).Children(func() {
							ui.Box().Style(s.Width(32), s.Height(32)).Children(func() {
								botAvatar(app, m, task, 32, false)
							})
							ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
								ui.Text(task.Name()).Style(
									s.FontSize(13), s.FontWeight(s.Medium), s.SingleLine(true),
									s.TextColor(app.Palette.Get().Ink),
								)
								ui.Text(botDetails(task)).Style(s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle))
							})
							ui.Box().Style(
								s.Width(20), s.Height(20), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
								s.BorderWidth(1), s.BorderColor(func() s.Color {
									if picked {
										return app.Palette.Get().Accent
									}
									return app.Palette.Get().Line
								}),
								s.Background(func() s.Color {
									if picked {
										return app.Palette.Get().Accent
									}
									return s.Transparent
								}),
							).Children(func() {
								if picked {
									icons.Icon("check").Style(s.Width(13), s.Height(13), s.TextColor(app.Palette.Get().Paper))
								}
							})
						})
					}
					errorLine(app, m.GroupErr.Get())
					ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
						kit.Button(app, kit.ButtonProps{Key: "group-save", Label: kit.Fixed(i18n.T("bots.save")), Tone: kit.Primary, Disabled: func() bool {
							return m.BusyPeek("group-save") || count < 2
						}, OnClick: func() { m.SaveGroup() }})
						kit.Link(app, "group-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.CloseGroupForm() })
					})
				})
			})
		})
	})
}

func groupChatView(app *state.App, m *Model, id string) {
	groupHeader(app, m, id)
	ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.MinHeight(0), s.Height(s.Fill)).Children(func() {
			groupThreadStrip(app, m, id)
			groupThreadList(app, m, id)
			groupQueue(app, m, id)
			groupComposer(app, m, id)
		})
		ui.Show(func() bool { return m.SideOpen.Get() }, func() {
			groupSide(app, m, id)
		}, func() {})
	})
}

func groupHeader(app *state.App, m *Model, id string) {
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(8), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: "group-back", Icon: "chevron-left", Label: kit.Fixed(i18n.T("bots.backToList")), OnClick: func() { m.CloseGroup() }})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
			ui.Text(func() string {
				th := m.Thread.Get()
				if th.Group.Name != "" {
					return th.Group.Name
				}
				if g, ok := m.findGroup(id); ok {
					return g.Name
				}
				return ""
			}).Style(s.FontSize(14), s.FontWeight(s.Semibold), s.SingleLine(true), s.TextColor(app.Palette.Get().Ink))
			ui.Text(func() string {
				th := m.Thread.Get()
				sub := fmt.Sprintf(i18n.T("bots.groupSub"), len(th.Group.Members))
				if groupBusy(th.Turn) {
					sub += " · " + i18n.T("bots.groupWorking")
				} else if th.Group.Writing {
					sub += " · " + i18n.T("bots.groupTyping")
				}
				return sub
			}).Style(s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Muted))
			ui.Dynamic(func() {
				_ = m.Thread.Get()
				_ = m.LookRev.Get()
				th := m.Thread.Peek()
				ui.Row().Style(s.Gap(2), s.Align(s.Center)).Children(func() {
					for _, mem := range th.Group.Members {
						ui.Box().Style(s.Width(18), s.Height(18)).Children(func() {
							memberAvatar(app, m, mem, 18, false)
						})
					}
				})
			})
		})
		kit.IconButton(app, kit.IconButtonProps{Key: "group-side-members", Icon: "robot", Label: kit.Fixed(i18n.T("bots.members")), Active: func() bool {
			return m.SideOpen.Get() && m.SideTab.Get() == "members"
		}, OnClick: func() { openSide(m, "members") }})
		kit.IconButton(app, kit.IconButtonProps{Key: "group-side-board", Icon: "layout-kanban", Label: kit.Fixed(i18n.T("bots.sideBoard")), Active: func() bool {
			return m.SideOpen.Get() && m.SideTab.Get() == "board"
		}, OnClick: func() { openSide(m, "board") }})
		kit.IconButton(app, kit.IconButtonProps{Key: "group-side-search", Icon: "search", Label: kit.Fixed(i18n.T("bots.sideSearch")), Active: func() bool {
			return m.SideOpen.Get() && m.SideTab.Get() == "search"
		}, OnClick: func() { openSide(m, "search") }})
		kit.IconButton(app, kit.IconButtonProps{Key: "group-side-toggle", Icon: "layout-sidebar-right", Label: kit.Fixed(i18n.T("bots.sidePanel")), Active: func() bool {
			return m.SideOpen.Get()
		}, OnClick: func() {
			open := !m.SideOpen.Peek()
			m.SideOpen.Set(open)
			if open && m.SideTab.Peek() == "" {
				m.SideTab.Set("members")
			}
		}})
	})
}

func openSide(m *Model, tab string) {
	if m.SideOpen.Peek() && m.SideTab.Peek() == tab {
		m.SideOpen.Set(false)
		return
	}
	m.SideOpen.Set(true)
	m.SideTab.Set(tab)
	id := m.GroupID.Peek()
	if tab == "board" && id != "" {
		m.loadBoard(id)
	}
}

func groupTurns(history []GroupTurn, cur *GroupTurn) []GroupTurn {
	out := append([]GroupTurn(nil), history...)
	if cur == nil || cur.Seq <= 0 {
		return out
	}
	if len(out) > 0 && out[len(out)-1].Seq == cur.Seq {
		out[len(out)-1] = *cur
		return out
	}
	if len(out) == 0 || out[len(out)-1].Seq < cur.Seq {
		out = append(out, *cur)
	}
	return out
}

func groupThreadStrip(app *state.App, m *Model, id string) {
	ui.Dynamic(func() {
		root := m.ThreadRoot.Get()
		if root == "" {
			return
		}
		text := ""
		uims := m.ThreadTurns.Get()
		if len(uims) > 0 {
			t := uims[0]
			if t.Quote != nil && t.Quote.Excerpt != "" {
				text = t.Quote.Excerpt
			} else {
				text = t.Text
			}
			if t.Quote != nil && t.Quote.Member != nil && t.Quote.Member.Name != "" {
				text = t.Quote.Member.Name + " · " + text
			}
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(8, 20), s.Gap(8), s.Align(s.Center),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
		).Children(func() {
			ui.Text(func() string { return i18n.T("bots.threadTitle") }).Style(
				s.FontSize(12), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text("· #"+root).Style(
				s.FontSize(11), s.Font("monospace"), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Text(truncateRunes(text, 80)).Style(
				s.FontSize(12), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			kit.IconButton(app, kit.IconButtonProps{Key: "group-thread-close", Icon: "close", Label: kit.Fixed(i18n.T("bots.close")), OnClick: func() { m.CloseThread() }})
		})
	})
}

func groupThreadList(app *state.App, m *Model, id string) {
	ui.Show(func() bool { return len(m.Turns.Get()) == 0 }, func() {
		ui.Dynamic(func() {
			root := m.ThreadRoot.Get()
			errText := m.ThreadErr.Get()
			loaded := m.ThreadLoaded.Get()
			ui.Column().Style(
				s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(8), s.Padding(40),
			).Children(func() {
				msg := i18n.Peek("bots.groupEmpty")
				hint := i18n.Peek("bots.groupEmptyHint")
				if root != "" {
					msg = i18n.Peek("bots.threadEmpty")
					hint = ""
					if errText != "" {
						msg = groupFill("bots.openThreadFailed", "error", errText)
					} else if !loaded {
						msg = i18n.Peek("bots.loading")
						hint = ""
					}
				}
				ui.Text(func() string { return msg }).Style(
					s.FontSize(13), s.Wrap(true), s.Align(s.Center),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				if hint != "" {
					ui.Text(func() string { return hint }).Style(
						s.FontSize(12), s.Wrap(true), s.Align(s.Center),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
		})
	}, func() {
		ui.DynamicOn(func() int { return m.LookRev.Get() }, func(_ int) {
			now := float64(time.Now().UnixMilli())
			ui.List(m.Turns, func(t GroupTurn) int { return t.Seq }, func(t GroupTurn, _ ui.ListRow) {
				turnRow(app, m, id, m.Thread.Peek().Group, t, now)
			}).Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(14, 20, 10, 20), s.Gap(10),
			).FollowEnd().FollowAnimation(ui.Smooth)
		})
	})
}

func memberTone(app *state.App, members []GroupMember, taskID string) s.Color {
	p := app.Palette.Get()
	idx := 0
	for i, mem := range members {
		if mem.TaskID == taskID {
			idx = i
			break
		}
	}
	tones := []s.Color{p.SyntaxFunction, p.SyntaxType, p.SyntaxString, p.SyntaxNumber, p.Info, p.SyntaxOperator}
	return tones[idx%len(tones)]
}

func messageActions(app *state.App, m *Model, groupID, root string, member *GroupMember, text string) {
	ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
		kit.Link(app, "group-quote:"+root, kit.Fixed(i18n.T("bots.reply")), func() {
			m.QuoteMessage(root, member, text)
		})
		kit.Link(app, "group-thread:"+root, kit.Fixed(i18n.T("bots.openThread")), func() {
			m.OpenThread(groupID, root)
		})
	})
}

func quoteBox(app *state.App, q *GroupQuote) {
	if q == nil || q.Excerpt == "" {
		return
	}
	who := i18n.Peek("bots.you")
	if q.Member != nil && q.Member.Name != "" {
		who = q.Member.Name
	}
	ui.Row().Style(
		s.MaxWidth(s.Percent(100)), s.Padding(4, 8), s.Gap(6), s.Align(s.Center),
		s.BorderWidth(0, 0, 0, 2), s.BorderColor(func() s.Color { return app.Palette.Get().Accent }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.Radius(6),
	).Children(func() {
		ui.Text(who).Style(s.FontSize(11), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
		ui.Text(truncateRunes(q.Excerpt, 120)).Style(s.FontSize(11), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}

func groupFilesList(app *state.App, m *Model, files []GroupFile, bot bool) {
	if len(files) == 0 {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for _, f := range files {
			file := f
			if bot && file.Kind == "image" {
				ui.Dynamic(func() {
					_ = m.GroupMediaRev.Get()
					if src := m.groupImage(file.Path); src != nil {
						ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(
							s.MaxWidth(260), s.MaxHeight(200), s.Radius(8),
						)
						return
					}
					ui.Text(file.Name).Style(s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				})
				continue
			}
			row := ui.Row().Style(
				s.Padding(3, 8), s.Radius(8), s.Gap(5), s.Align(s.Center),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
			).Children(func() {
				icons.Icon("paperclip").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				ui.Text(file.Name).Style(s.FontSize(11), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				if !bot && file.Kind != "text" {
					ui.Text(" · "+i18n.Peek("bots.fileUnread")).Style(
						s.FontSize(11), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
			_ = row
		}
	})
}

func turnRow(app *state.App, m *Model, groupID string, group BotGroup, turn GroupTurn, now float64) {
	if turn.Author == nil {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
			ui.Column().Style(s.MaxWidth(s.Percent(82)), s.Gap(4), s.Align(s.End)).Children(func() {
				quoteBox(app, turn.Quote)
				ui.Box().Style(
					s.Padding(8, 14), s.Radius(12),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				).Children(func() {
					markdown.View(func() string { return turn.Text }, groupMD(app))
				})
				groupFilesList(app, m, turn.Files, false)
				ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
					kit.Link(app, "group-handoff:"+strconv.Itoa(turn.Seq), kit.Fixed(i18n.T("bots.handoff")), func() {
						m.OpenHandoff(HandoffSource{From: strconv.Itoa(turn.Seq), Text: turn.Text})
					})
					messageActions(app, m, groupID, strconv.Itoa(turn.Seq), nil, turn.Text)
				})
			})
		})
	} else {
		author := *turn.Author
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			ui.Box().Style(s.Width(30), s.Height(30)).Children(func() {
				memberAvatar(app, m, author, 30, false)
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
				ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
					ui.Text(botNameOr(author, m.Payload.Peek().Tasks)).Style(
						s.FontSize(13), s.FontWeight(s.Semibold),
						s.TextColor(memberTone(app, group.Members, author.TaskID)),
					)
					ui.Text("@"+author.Handle).Style(
						s.Font("monospace"), s.FontSize(11),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				quoteBox(app, turn.Quote)
				if turn.Text != "" {
					ui.Column().Style(
						s.Width(s.Fill), s.Padding(8, 14), s.Radius(12),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
					).Children(func() {
						markdown.View(func() string { return turn.Text }, groupMD(app))
					})
				}
				groupFilesList(app, m, turn.Files, true)
				messageActions(app, m, groupID, strconv.Itoa(turn.Seq), &author, turn.Text)
			})
		})
	}
	turnNoteRow(app, turn)
	for i, r := range turn.Replies {
		reply := r
		ref := fmt.Sprintf("%d.%d", turn.Seq, i+1)
		if reply.ID > 0 {
			ref = fmt.Sprintf("%d.%d", turn.Seq, reply.ID)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
			ui.Box().Style(s.Width(30), s.Height(30)).Children(func() {
				memberAvatar(app, m, reply.Member, 30, reply.State == "pending")
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
				ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
					ui.Text(botNameOr(reply.Member, m.Payload.Peek().Tasks)).Style(
						s.FontSize(13), s.FontWeight(s.Semibold),
						s.TextColor(memberTone(app, group.Members, reply.Member.TaskID)),
					)
					ui.Text("@"+reply.Member.Handle).Style(
						s.Font("monospace"), s.FontSize(11),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					if reply.State == "pending" {
						status := i18n.T("bots.replyThinking")
						if reply.Typing {
							status = i18n.T("bots.memberTyping")
						} else if reply.Stage == "judge" {
							status = i18n.T("bots.replyJudging")
						}
						ui.Text(status).Style(s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
					}
				})
				replyBody(app, m, groupID, turn, reply, ref)
				bodyText := reply.Text
				if bodyText == "" {
					bodyText = reply.Partial
				}
				messageActions(app, m, groupID, ref, &reply.Member, bodyText)
			})
		})
	}
}

func replyBody(app *state.App, m *Model, groupID string, turn GroupTurn, reply GroupReply, ref string) {
	switch reply.State {
	case "done":
		if reply.Text != "" {
			markdown.View(func() string { return reply.Text }, groupMD(app))
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				kit.Link(app, "group-handoff:"+ref, kit.Fixed(i18n.T("bots.handoff")), func() {
					m.OpenHandoff(HandoffSource{From: ref, Text: reply.Text})
				})
			})
		}
	case "pending":
		if reply.Partial != "" {
			ui.Column().Style(s.Width(s.Fill), s.Opacity(0.75)).Children(func() {
				markdown.View(func() string { return reply.Partial }, groupMD(app))
			})
		}
	case "silent":
		text := i18n.T("bots.replySilent")
		if reply.Why != "" {
			text += " · " + i18n.T("bots.why."+reply.Why)
		}
		ui.Text(text).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	case "failed", "unavailable", "interrupted", "stopped":
		text := i18n.T("bots.replyFailed")
		switch reply.State {
		case "unavailable":
			text = i18n.T("bots.replyUnavailable")
		case "interrupted":
			text = i18n.T("bots.replyInterrupted")
		case "stopped":
			text = i18n.T("bots.replyStopped")
		}
		if reply.Fault != "" {
			text += " · " + i18n.T("bots.fault."+reply.Fault)
		}
		ui.Text(text).Style(s.FontSize(12), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Warning }))
	}
	if reply.Ask != nil {
		askCard(app, m, groupID, turn.Seq, reply, *reply.Ask)
	}
	if reply.Offer != nil && reply.Offer.Closed == "" {
		offerCard(app, m, groupID, ref, reply.Offer)
	}
}

func askCard(app *state.App, m *Model, groupID string, seq int, reply GroupReply, ask HeadlessAsk) {
	ui.Column().Style(
		s.Width(s.Fill), s.MaxWidth(520), s.Padding(10, 12), s.Gap(6), s.Radius(10),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(ask.Title).Style(s.FontSize(13), s.FontWeight(s.Medium), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
		for _, line := range ask.Body {
			ui.Text(line).Style(s.FontSize(12), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
		}
		ui.Row().Style(s.Gap(6), s.Wrap(true)).Children(func() {
			for _, opt := range ask.Options {
				o := opt
				kit.Button(app, kit.ButtonProps{Key: "group-ask:" + ask.ID + ":" + o.Key, Label: kit.Fixed(o.Label), Disabled: func() bool {
					return m.BusyPeek("group-answer:" + groupID + ":" + ask.ID)
				}, OnClick: func() {
					m.AnswerGroupAsk(groupID, seq, reply.Member.TaskID, ask.ID, o.Key)
				}})
			}
		})
	})
}

func offerCard(app *state.App, m *Model, groupID, ref string, offer *GroupOffer) {
	ui.Column().Style(
		s.Width(s.Fill), s.MaxWidth(520), s.Padding(10, 12), s.Gap(6), s.Radius(10),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("bots.offerTitle") }).Style(
			s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
		)
		for _, item := range offer.Items {
			text := item.Kind + ": " + item.Text
			if item.URL != "" {
				text += " " + item.URL
			}
			ui.Text(text).Style(s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
		}
		if offer.Full {
			ui.Text(func() string { return i18n.T("bots.offerFull") }).Style(
				s.FontSize(11), s.TextColor(app.Palette.Get().Warning),
			)
		}
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "group-offer-take:" + ref, Label: kit.Fixed(i18n.T("bots.offerTake")), Tone: kit.Primary, Disabled: func() bool {
				return m.BusyPeek("offer:" + groupID)
			}, OnClick: func() { m.OfferTake(groupID, ref) }})
			kit.Link(app, "group-offer-decline:"+ref, kit.Fixed(i18n.T("bots.offerDecline")), func() {
				m.OfferDecline(groupID, ref)
			})
		})
	})
}

func turnNoteRow(app *state.App, turn GroupTurn) {
	if turn.Took != nil && len(turn.Took.Board) > 0 {
		ui.Text(fmt.Sprintf(i18n.T("bots.tookNote"), strings.Join(turn.Took.Board, ", "))).Style(
			s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
	if len(turn.Replies) == 0 && turn.Status == "failed" {
		text := i18n.T("bots.turnFailed")
		if turn.Fault != "" {
			text += " · " + i18n.T("bots.fault."+turn.Fault)
		}
		ui.Text(text).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Warning }))
	}
	if turn.Ended == "stopped" {
		ui.Text(func() string { return i18n.T("bots.turnStopped") }).Style(
			s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
	if turn.Ended == "fuse" {
		ui.Text(func() string { return i18n.T("bots.turnFuse") }).Style(
			s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
}

func groupQueue(app *state.App, m *Model, id string) {
	ui.Dynamic(func() {
		_ = m.Thread.Get()
		_ = m.Busy.Get()
		th := m.Thread.Get()
		if len(th.Queue) == 0 {
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 20, 6, 20), s.Gap(6)).Children(func() {
			for _, q := range th.Queue {
				item := q
				ui.Row().Style(
					s.Width(s.Fill), s.Padding(6, 10), s.Gap(8), s.Radius(8), s.Align(s.Center),
					s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
					s.Background(app.Palette.Get().Inset),
				).Children(func() {
					ui.Text(truncateRunes(item.Text, 120)).Style(
						s.FontSize(12), s.Grow(1), s.SingleLine(true),
						s.TextColor(app.Palette.Get().Muted),
					)
					if item.State == "stale" {
						ui.Text(func() string { return i18n.T("bots.queueStale") }).Style(
							s.FontSize(11), s.TextColor(app.Palette.Get().Warning),
						)
					}
					kit.IconButton(app, kit.IconButtonProps{Key: "group-queue-cancel:" + item.ID, Icon: "close", Label: kit.Fixed(i18n.T("bots.queueCancel")), OnClick: func() {
						m.CancelQueued(id, item.ID)
					}})
				})
			}
		})
	})
}

func insertMention(sig *ui.Signal[string], ta *ui.TextAreaElement, handle string) {
	cur := sig.Peek()
	_, at := mentionToken(cur)
	token := "@" + handle + " "
	if at >= 0 {
		if ta != nil && ta.Valid() {
			start := utf8.RuneCountInString(cur[:at])
			end := utf8.RuneCountInString(cur)
			ta.ReplaceText(start, end, token)
			return
		}
		sig.Set(cur[:at] + token)
		return
	}
	need := ""
	if cur != "" && !strings.HasSuffix(cur, " ") && !strings.HasSuffix(cur, "\n") {
		need = " "
	}
	sig.Set(cur + need + token)
}

func groupFileScope(files []GroupFile) string {
	var shut, big, cut []string
	room := 32000
	for _, f := range files {
		switch {
		case f.Kind == "image" || f.Kind == "pdf":
			shut = append(shut, f.Name)
		case f.Bytes > 256*1024:
			big = append(big, f.Name)
		default:
			if f.Bytes > room {
				cut = append(cut, f.Name)
			}
			room -= f.Bytes
			if room < 0 {
				room = 0
			}
		}
	}
	out := []string{}
	if len(shut) > 0 {
		out = append(out, groupFill("bots.filesShut", "names", strings.Join(shut, ", ")))
	}
	if len(big) > 0 {
		out = append(out, groupFill("bots.filesBig", "names", strings.Join(big, ", ")))
	}
	if len(cut) > 0 {
		out = append(out, groupFill("bots.filesLong", "kb", "32", "names", strings.Join(cut, ", ")))
	}
	return strings.Join(out, " ")
}

func groupComposer(app *state.App, m *Model, id string) {
	draftFor := func(root string) *ui.Signal[string] {
		return m.draft(groupDraftKey(id, root))
	}
	sig := draftFor(m.ThreadRoot.Peek())
	var ta *ui.TextAreaElement
	mentionKey := func() string {
		root := m.ThreadRoot.Get()
		text := draftFor(root).Get()
		q, at := mentionToken(text)
		if at < 0 {
			return "\x00none"
		}
		return "q:" + q
	}
	submit := func() {
		text := strings.TrimSpace(sig.Peek())
		if text == "" {
			return
		}
		if utf8.RuneCountInString(text) > 12000 {
			m.toast("error", groupFill("bots.tooLong", "limit", "12000"))
			return
		}
		th := m.Thread.Peek()
		replyTo := ""
		if q := m.GroupQuote.Peek(); q != nil {
			replyTo = q.Ref
		}
		thread := m.ThreadRoot.Peek()
		files := append([]GroupFile(nil), m.GroupFiles.Peek()...)
		m.sendGroup(id, text, th.Group.Updated, replyTo, thread, files)
	}
	sendOrInsert := func() {
		text := sig.Peek()
		q, at := mentionToken(text)
		if at >= 0 {
			choices := mentionChoices(m.Thread.Peek().Group, q)
			if len(choices) > 0 {
				insertMention(sig, ta, choices[0].Handle)
				return
			}
		}
		submit()
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10, 20, 14, 20), s.Gap(6),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).OnFileDrop(func(paths []string) {
		m.AttachGroupPaths(paths)
	}).Children(func() {
		ui.DynamicOn(mentionKey, func(key string) {
			if key == "\x00none" {
				return
			}
			group := m.Thread.Peek().Group
			q := ""
			if strings.HasPrefix(key, "q:") {
				q = strings.TrimPrefix(key, "q:")
			}
			choices := mentionChoices(group, q)
			showEveryone := q == "" || strings.HasPrefix(strings.ToLower("everyone"), strings.ToLower(q))
			if len(choices) == 0 && !showEveryone {
				return
			}
			ui.Row().Style(
				s.Width(s.Fill), s.Padding(6, 8), s.Gap(6), s.Wrap(true), s.Radius(8), s.Align(s.Center),
				s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
				s.Background(app.Palette.Get().Inset),
			).Children(func() {
				for _, mem := range choices {
					member := mem
					hovered := ui.NewSignal(false)
					label := "@" + member.Handle
					ui.Box().Style(
						s.Height(28), s.Padding(0, 8), s.Radius(999), s.Gap(5), s.Align(s.Center),
						s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Key("group-mention:" + member.Handle).Role(ui.RoleButton).Label(label).
						OnHover(hovered.Set).OnClick(func() {
						insertMention(sig, ta, member.Handle)
					}).Children(func() {
						ui.Box().Style(s.Width(18), s.Height(18)).Children(func() {
							memberAvatar(app, m, member, 18, false)
						})
						ui.Text(label).Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
					})
				}
				if showEveryone {
					hovered := ui.NewSignal(false)
					ui.Box().Style(
						s.Height(28), s.Padding(0, 10), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
						s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Key("group-mention:everyone").Role(ui.RoleButton).Label("@everyone").
						OnHover(hovered.Set).OnClick(func() {
						insertMention(sig, ta, "everyone")
					}).Children(func() {
						ui.Text("@everyone").Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
				}
			})
		})
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(12), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Dynamic(func() {
				if q := m.GroupQuote.Get(); q != nil {
					who := i18n.T("bots.you")
					if q.Member != nil && q.Member.Name != "" {
						who = q.Member.Name
					}
					ui.Row().Style(
						s.Width(s.Fill), s.Padding(6, 10), s.Gap(6), s.Align(s.Center),
						s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
					).Children(func() {
						ui.Text(func() string { return groupFill("bots.replyingTo", "name", who) }).Style(
							s.FontSize(11), s.FontWeight(s.Medium), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
						)
						ui.Text(func() string { return truncateRunes(q.Excerpt, 80) }).Style(
							s.FontSize(11), s.Grow(1), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						kit.IconButton(app, kit.IconButtonProps{Key: "group-quote-cancel", Icon: "close", Label: kit.Fixed(i18n.T("bots.cancelReply")), OnClick: func() { m.ClearQuote() }})
					})
				}
			})
			ui.Dynamic(func() {
				_ = m.GroupFiles.Get()
				_ = m.GroupUploading.Get()
				files := m.GroupFiles.Peek()
				uploading := m.GroupUploading.Peek()
				if len(files) == 0 && uploading == 0 {
					return
				}
				ui.Row().Style(s.Width(s.Fill), s.Padding(6, 10, 0, 10), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
					for _, f := range files {
						file := f
						ui.Row().Style(
							s.Padding(3, 8), s.Radius(8), s.Gap(5), s.Align(s.Center),
							s.Background(func() s.Color { return app.Palette.Get().Surface }),
							s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
						).Children(func() {
							ui.Text(file.Name).Style(s.FontSize(11), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
							kit.IconButton(app, kit.IconButtonProps{Key: "group-file-remove:" + file.Name, Icon: "close", Label: kit.Fixed(groupFill("bots.fileRemove", "name", file.Name)), OnClick: func() { m.RemoveGroupFile(file.Path) }})
						})
					}
					if uploading > 0 {
						ui.Text("…").Style(s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
					}
				})
				if scope := groupFileScope(files); scope != "" {
					ui.Text(scope).Style(
						s.FontSize(11), s.Padding(2, 10, 0, 10), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
				}
			})
			ui.DynamicOn(func() string { return m.ThreadRoot.Get() }, func(root string) {
				sig = draftFor(root)
				ta = ui.TextArea(sig)
				ta.Lines(1, 6).
					Placeholder(func() string {
						if m.ThreadRoot.Peek() != "" {
							return i18n.T("bots.threadPrompt")
						}
						return i18n.T("bots.groupPlaceholder")
					}).
					OnPaste(func(text string) bool { return m.PasteGroupFiles() }).
					OnTextKey(func(k ui.TextKey) bool {
						if ta != nil && ta.Valid() && ta.Composing() {
							return false
						}
						if k.Key == ui.KeyEnter && k.Mods == ui.Shift {
							if ta != nil && ta.Valid() {
								start, end := ta.TextSelection()
								ta.ReplaceText(start, end, "\n")
							}
							return true
						}
						if k.Key == ui.KeyEnter && k.Mods == 0 {
							sendOrInsert()
							return true
						}
						return false
					}).
					Style(
						s.Width(s.Fill), s.MinHeight(36), s.MaxHeight(150), s.Padding(10, 14),
						s.FontSize(14), s.LineHeight(1.4), s.TextColor(app.Palette.Get().Ink),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
						s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
					).
					Key("group-input").
					Label(func() string { return i18n.T("bots.groupPlaceholder") })
			})
			ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8, 8, 8), s.Gap(6), s.Align(s.Center)).Children(func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "group-attach", Icon: "paperclip", Label: kit.Fixed(i18n.T("bots.attach")), OnClick: func() { m.PickGroupFiles() }})
				ui.Text(func() string { return i18n.T("bots.groupHint") }).Style(
					s.FontSize(11), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Show(func() bool {
					return groupBusy(m.Thread.Get().Turn)
				}, func() {
					kit.Button(app, kit.ButtonProps{Key: "group-stop", Label: kit.Fixed(i18n.T("bots.stop")), Disabled: func() bool {
						return m.BusyPeek("group-stop:" + id)
					}, OnClick: func() {
						th := m.Thread.Peek()
						seq := 0
						if th.Turn != nil {
							seq = th.Turn.Seq
						}
						m.StopGroup(id, seq)
					}})
				}, func() {})
				kit.Button(app, kit.ButtonProps{Key: "group-send", Label: kit.Fixed(i18n.T("bots.send")), Tone: kit.Primary, Disabled: func() bool {
					root := m.ThreadRoot.Get()
					return m.BusyPeek("group-send:"+id) || strings.TrimSpace(draftFor(root).Get()) == ""
				}, OnClick: submit})
			})
		})
		ui.Show(func() bool { return m.GroupErr.Get() != "" }, func() {
			errorLine(app, m.GroupErr.Peek())
		}, func() {})
	})
}

func groupSide(app *state.App, m *Model, id string) {
	ui.Column().Style(
		s.Width(330), s.MinHeight(0), s.Height(s.Fill),
		s.BorderWidth(0, 0, 0, 1), s.BorderColor(app.Palette.Get().LineFaint),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
	).Children(func() {
		ui.Dynamic(func() {
			_ = m.HandoffSource.Get()
			tab := m.SideTab.Get()
			ui.Row().Style(s.Width(s.Fill), s.Padding(8, 8), s.Gap(4), s.Align(s.Center), s.Wrap(true)).Children(func() {
				sideTabButton(app, m, "members", i18n.T("bots.members"))
				sideTabButton(app, m, "threads", i18n.T("bots.sideThreads"))
				sideTabButton(app, m, "board", i18n.T("bots.sideBoard"))
				sideTabButton(app, m, "search", i18n.T("bots.sideSearch"))
				if src := m.HandoffSource.Get(); src.From != "" || src.Item != "" {
					sideTabButton(app, m, "handoff", i18n.T("bots.handoff"))
				}
				ui.Box().Style(s.Grow(1))
				kit.IconButton(app, kit.IconButtonProps{Key: "group-side-close", Icon: "close", Label: kit.Fixed(i18n.T("bots.close")), OnClick: func() { m.SideOpen.Set(false) }})
			})
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(10, 10, 20, 10), s.Gap(8)).Children(func() {
					switch tab {
					case "board":
						boardPane(app, m, id)
					case "threads":
						threadsPane(app, m, id)
					case "search":
						searchPane(app, m, id)
					case "handoff":
						handoffPane(app, m, id)
					default:
						membersPane(app, m, id)
					}
				})
			})
		})
	})
}

func sideTabButton(app *state.App, m *Model, id, label string) {
	active := m.SideTab.Peek() == id
	hovered := ui.NewSignal(false)
	ui.Box().Style(
		s.Height(26), s.Padding(0, 9), s.Radius(7), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Key("group-side-tab:" + id).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(func() {
		m.SideTab.Set(id)
		if id == "board" {
			m.loadBoard(m.GroupID.Peek())
		}
		if id == "threads" {
			m.loadThreads(m.GroupID.Peek())
		}
	}).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func threadsPane(app *state.App, m *Model, id string) {
	ui.Dynamic(func() {
		_ = m.ThreadList.Get()
		_ = m.ThreadListLoaded.Get()
		if !m.ThreadListLoaded.Get() {
			ui.Text(func() string { return i18n.T("bots.loading") }).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			return
		}
		list := m.ThreadList.Get()
		if len(list) == 0 {
			ui.Text(func() string { return i18n.T("bots.threadsEmpty") }).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			return
		}
		for _, item := range list {
			it := item
			excerpt := "#" + it.Root
			if it.Quote != nil && it.Quote.Excerpt != "" {
				who := i18n.Peek("bots.you")
				if it.Quote.Member != nil && it.Quote.Member.Name != "" {
					who = it.Quote.Member.Name
				}
				excerpt = who + ": " + truncateRunes(it.Quote.Excerpt, 60)
			}
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(6, 8), s.Radius(8), s.Gap(2), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).OnClick(func() {
				m.OpenThread(id, it.Root)
				m.SideOpen.Set(false)
			}).Key("group-thread-row:" + it.Root).Role(ui.RoleButton).Label(excerpt).Children(func() {
				ui.Text(excerpt).Style(s.FontSize(12), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Text(fmt.Sprintf("%d", it.Count)).Style(
					s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
		}
	})
}

func membersPane(app *state.App, m *Model, id string) {
	_ = m.Thread.Get()
	_ = m.GroupInfo.Get()
	_ = m.Payload.Get()
	_ = m.LookRev.Get()
	_ = m.GroupDeleteConfirm.Get()
	_ = m.Busy.Get()
	th := m.Thread.Peek()
	info := m.GroupInfo.Peek()
	busy := map[string]bool{}
	for _, r := range th.Runs {
		if r.Working || r.Typing {
			busy[r.Member.TaskID] = true
		}
	}
	for _, mem := range th.Group.Members {
		member := mem
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(6, 8), s.Gap(4), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Box().Style(s.Width(30), s.Height(30)).Children(func() {
					memberAvatar(app, m, member, 30, busy[member.TaskID])
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
					ui.Text(botNameOr(member, m.Payload.Peek().Tasks)).Style(
						s.FontSize(13), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(app.Palette.Get().Ink),
					)
					ui.Text("@"+member.Handle).Style(
						s.Font("monospace"), s.FontSize(11), s.TextColor(app.Palette.Get().Subtle),
					)
				})
				if busy[member.TaskID] {
					ui.Text(func() string { return i18n.T("bots.memberWorking") }).Style(
						s.FontSize(11), s.TextColor(app.Palette.Get().Accent),
					)
				}
			})
			if role := info[member.TaskID]; role != "" {
				ui.Text(role).Style(s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
			}
			kit.Link(app, "group-mention-insert:"+member.Handle, kit.Fixed("@"+member.Handle), func() {
				insertMention(m.draft(groupDraftKey(id)), nil, member.Handle)
			})
		})
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		kit.Button(app, kit.ButtonProps{Key: "group-edit", Label: kit.Fixed(i18n.T("bots.editGroup")), OnClick: func() { m.OpenGroupForm(id) }})
		if m.GroupDeleteConfirm.Get() == id {
			kit.Button(app, kit.ButtonProps{Key: "group-dissolve-confirm", Label: kit.Fixed(i18n.T("bots.dissolve")), Tone: kit.Primary, Disabled: func() bool {
				return m.BusyPeek("group-delete:" + id)
			}, OnClick: func() {
				if g, ok := m.findGroup(id); ok {
					m.DeleteGroup(g)
				}
			}})
			kit.Link(app, "group-dissolve-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.GroupDeleteConfirm.Set("") })
		} else {
			kit.Button(app, kit.ButtonProps{Key: "group-dissolve", Label: kit.Fixed(i18n.T("bots.dissolve")), OnClick: func() { m.GroupDeleteConfirm.Set(id) }})
		}
	})
}

func boardPane(app *state.App, m *Model, id string) {
	_ = m.Board.Get()
	_ = m.BoardErr.Get()
	_ = m.Busy.Get()
	_ = m.BoardAddKind.Get()
	board := m.Board.Peek()
	kinds := []string{"todo", "point", "decision", "link"}
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for _, k := range kinds {
			kind := k
			kit.Button(app, kit.ButtonProps{Key: "board-kind:" + kind, Label: kit.Fixed(i18n.T("bots.board_" + kind)), Tone: kit.PrimaryIf(m.BoardAddKind.Peek() == kind), OnClick: func() {
				m.BoardAddKind.Set(kind)
			}})
		}
	})
	textInput(app, m.BoardAddText, "board-add-text", i18n.T("bots.boardText"), i18n.T("bots.boardText"),
		func() { m.BoardAdd(id) })
	if m.BoardAddKind.Get() == "link" {
		textInput(app, m.BoardAddURL, "board-add-url", i18n.T("bots.boardUrl"), "https://…", nil)
	}
	kit.Button(app, kit.ButtonProps{Key: "board-add", Label: kit.Fixed(i18n.T("bots.boardAdd")), Tone: kit.Primary, Disabled: func() bool {
		return m.BusyPeek("board-add:"+id) || strings.TrimSpace(m.BoardAddText.Get()) == ""
	}, OnClick: func() { m.BoardAdd(id) }})
	errorLine(app, m.BoardErr.Peek())
	groups := boardGroups(board)
	if len(board.Items) == 0 {
		ui.Text(func() string { return i18n.T("bots.boardEmpty") }).Style(
			s.FontSize(12), s.Padding(6, 2), s.TextColor(app.Palette.Get().Subtle),
		)
		return
	}
	for _, kind := range kinds {
		items := groups[kind]
		if len(items) == 0 {
			continue
		}
		ui.Text(func() string { return i18n.T("bots.board_" + kind) }).Style(
			s.FontSize(11), s.FontWeight(s.Semibold), s.Padding(6, 2, 0, 2),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		for _, item := range items {
			it := item
			done := it.Done != nil
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(6, 8), s.Gap(4), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Start)).Children(func() {
					if it.Kind == "todo" {
						kit.IconButton(app, kit.IconButtonProps{Key: "board-done:" + it.ID, Icon: checkIcon(done), Label: kit.Fixed(i18n.T("bots.boardToggle")), Active: func() bool { return done }, OnClick: func() {
							m.BoardDone(id, it.ID, !done)
						}})
					}
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
						ui.Text(it.Text).Style(
							s.FontSize(13), s.Wrap(true),
							s.TextColor(func() s.Color {
								if done {
									return app.Palette.Get().Subtle
								}
								return app.Palette.Get().Ink
							}),
						)
						if it.URL != "" {
							ui.Text(it.URL).Style(s.FontSize(11), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
						}
						ui.Text(boardBy(it)).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Subtle))
					})
					kit.IconButton(app, kit.IconButtonProps{Key: "board-remove:" + it.ID, Icon: "close", Label: kit.Fixed(i18n.T("bots.boardRemove")), OnClick: func() {
						m.BoardRemove(id, it.ID)
					}})
				})
				ui.Row().Style(s.Gap(4)).Children(func() {
					kit.Link(app, "board-handoff:"+it.ID, kit.Fixed(i18n.T("bots.handoff")), func() {
						m.OpenHandoff(HandoffSource{Item: it.ID, Text: it.Text})
					})
				})
			})
		}
	}
}

func checkIcon(done bool) string {
	if done {
		return "check"
	}
	return "circle-dot"
}

func boardBy(item BoardItem) string {
	if item.By.Kind == "bot" && item.By.Member != nil {
		return "@" + item.By.Member.Handle
	}
	return i18n.Peek("bots.byYou")
}

func searchPane(app *state.App, m *Model, id string) {
	_ = m.SearchResult.Get()
	_ = m.SearchErr.Get()
	_ = m.Around.Get()
	_ = m.AroundErr.Get()
	_ = m.Busy.Get()
	textInput(app, m.SearchQuery, "group-search-input", i18n.T("bots.searchPlaceholder"), i18n.T("bots.searchPlaceholder"),
		func() { m.SearchGroup(id) })
	ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
		kit.Button(app, kit.ButtonProps{Key: "group-search-run", Label: kit.Fixed(i18n.T("bots.sideSearch")), Tone: kit.Primary, Disabled: func() bool {
			return m.BusyPeek("search:"+id) || strings.TrimSpace(m.SearchQuery.Get()) == ""
		}, OnClick: func() { m.SearchGroup(id) }})
		ui.Text(func() string { return i18n.T("bots.searchNote") }).Style(
			s.FontSize(11), s.Grow(1), s.Wrap(true), s.TextColor(app.Palette.Get().Subtle),
		)
	})
	errorLine(app, m.SearchErr.Peek())
	errorLine(app, m.AroundErr.Peek())
	now := float64(time.Now().UnixMilli())
	for _, hit := range m.SearchResult.Peek().Hits {
		h := hit
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(6, 8), s.Gap(4), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				name := i18n.T("bots.you")
				if h.Member != nil {
					name = h.Member.Name
				}
				ui.Text(name).Style(s.FontSize(12), s.FontWeight(s.Medium), s.SingleLine(true), s.TextColor(app.Palette.Get().Ink))
				ui.Text(tsLabel(h.At, now)).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Subtle))
				ui.Box().Style(s.Grow(1))
				kit.Link(app, "group-around:"+h.Ref, kit.Fixed(i18n.T("bots.around")), func() { m.GroupAround(id, h.Ref) })
			})
			ui.Text(h.Text).Style(s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
		})
	}
	if around := m.Around.Peek(); len(around.Turns) > 0 {
		ui.Text(func() string { return i18n.T("bots.aroundTitle") }).Style(
			s.FontSize(11), s.FontWeight(s.Semibold), s.Padding(8, 2, 0, 2),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		for _, turn := range around.Turns {
			t := turn
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(6, 8), s.Gap(3), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
			).Children(func() {
				who := i18n.T("bots.you")
				if t.Author != nil {
					who = t.Author.Name
				}
				ui.Text(who+": "+t.Text).Style(s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
				for _, r := range t.Replies {
					if r.State == "done" && r.Text != "" {
						ui.Text(r.Member.Name+": "+r.Text).Style(
							s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
						)
					}
				}
			})
		}
	}
}

func handoffPane(app *state.App, m *Model, id string) {
	_ = m.HandoffSource.Get()
	_ = m.HandoffKind.Get()
	_ = m.HandoffPreview.Get()
	_ = m.HandoffErr.Get()
	_ = m.HandoffDone.Get()
	_ = m.Payload.Get()
	_ = m.Busy.Get()
	src := m.HandoffSource.Peek()
	ui.Text(func() string { return i18n.T("bots.handoffSource") }).Style(
		s.FontSize(11), s.FontWeight(s.Semibold), s.TextColor(app.Palette.Get().Subtle),
	)
	ui.Text(truncateRunes(src.Text, 220)).Style(s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted))
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
		for _, kind := range []string{"session", "issue"} {
			k := kind
			label := i18nLabel(kind)
			kit.Button(app, kit.ButtonProps{Key: "handoff-kind:" + k, Label: kit.Fixed(label), Tone: kit.PrimaryIf(m.HandoffKind.Peek() == k), OnClick: func() {
				m.HandoffKind.Set(k)
				m.HandoffPreview.Set("")
				m.HandoffSeen.Set("")
				m.HandoffDone.Set("")
				m.HandoffErr.Set("")
				if k == "session" {
					m.HandoffTarget.Set("")
				} else {
					m.HandoffTarget.Set("")
				}
			}})
		}
	})
	ui.Text(func() string {
		if m.HandoffKind.Peek() == "issue" {
			return i18n.T("bots.handoffRepo")
		}
		return i18n.T("bots.handoffSession")
	}).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Subtle))
	textInput(app, m.HandoffTarget, "handoff-target", i18n.T("bots.handoffTarget"), i18n.T("bots.handoffTarget"), nil)
	if m.HandoffPreview.Peek() == "" && m.HandoffDone.Peek() == "" {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
			if m.HandoffKind.Peek() == "session" {
				shown := 0
				for _, t := range m.Payload.Peek().Tasks {
					if t.Archived || t.Deleting || t.ID == id || shown >= 8 {
						continue
					}
					shown++
					task := t
					kit.Button(app, kit.ButtonProps{Key: "handoff-pick:" + task.ID, Label: kit.Fixed(truncateRunes(task.Name(), 22)), OnClick: func() {
						m.HandoffTarget.Set(task.ID)
					}})
				}
			} else {
				seen := map[string]bool{}
				shown := 0
				for _, t := range m.Payload.Peek().Tasks {
					if t.Repo == "" || seen[t.Repo] || shown >= 6 {
						continue
					}
					seen[t.Repo] = true
					shown++
					repo := t.Repo
					kit.Button(app, kit.ButtonProps{Key: "handoff-repo:" + repo, Label: kit.Fixed(repoFolder(repo)), OnClick: func() {
						m.HandoffTarget.Set(repo)
					}})
				}
			}
		})
	}
	if preview := m.HandoffPreview.Peek(); preview != "" {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(8, 10), s.Gap(6), s.Radius(8),
			s.Background(app.Palette.Get().Inset), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
		).Children(func() {
			ui.ScrollView().Style(s.MaxHeight(200), s.Width(s.Fill)).Children(func() {
				ui.Text(func() string { return preview }).Selectable().Style(
					s.FontSize(12), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Ink),
				)
			})
		})
		kit.Button(app, kit.ButtonProps{Key: "handoff-confirm", Label: kit.Fixed(i18n.T("bots.handoffConfirm")), Tone: kit.Primary, Disabled: func() bool {
			return m.BusyPeek("handoff:" + id)
		}, OnClick: func() { m.HandoffSend(id) }})
	} else if m.HandoffDone.Peek() == "" {
		kit.Button(app, kit.ButtonProps{Key: "handoff-preview", Label: kit.Fixed(i18n.T("bots.handoffPreview")), Tone: kit.Primary, Disabled: func() bool {
			return m.BusyPeek("handoff:"+id) || strings.TrimSpace(m.HandoffTarget.Get()) == ""
		}, OnClick: func() { m.HandoffDry(id) }})
	}
	errorLine(app, m.HandoffErr.Peek())
	if done := m.HandoffDone.Peek(); done != "" {
		ui.Text(i18n.T("bots.handoffSent")+" "+done).Style(
			s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Success),
		)
		kit.Link(app, "handoff-new", kit.Fixed(i18n.T("bots.handoffAnother")), func() { m.setHandoffSource(HandoffSource{}) })
	}
	kit.Link(app, "handoff-close", kit.Fixed(i18n.T("bots.handoffClose")), func() {
		m.setHandoffSource(HandoffSource{})
		m.SideTab.Set("members")
	})
}

func i18nLabel(kind string) string {
	if kind == "issue" {
		return i18n.T("bots.handoffIssue")
	}
	return i18n.T("bots.handoffToSession")
}
