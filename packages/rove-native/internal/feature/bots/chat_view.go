package bots

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func groupChatView(app *state.App, m *Model, id string) {
	m.ctx = ui.Current()
	botsideLoadOwner(app, m)
	botside(m).handOff = func(_ *state.App, m *Model, _, itemID, text string) {
		chatHandOff(m, HandoffSource{Item: itemID, Text: text})
	}
	m.StartGroupPoll(id)
	v := newChatScreen(app, m, id)
	st := botside(m)
	st.jumpID, st.jump = id, v.reveal
	ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.MinHeight(0), s.Height(s.Fill)).Children(func() {
			v.head()
			v.stream()
			v.bottom()
		})
		groupSidePane(app, m, id)
	})
	chatHandDialog(app, m)
	chatFollowDialog(app, m)
	groupDialogs(app, m)
}

func (v *chatScreen) mode() string {
	m := v.m
	c := chatOf(m)
	c.track()
	th := m.Thread.Get()
	switch {
	case c.gone == v.id:
		return "gone"
	case th.Group.ID != v.id:
		if c.readErr != "" {
			return "error"
		}
		return "loading"
	case th.Turn == nil:
		return "empty"
	}
	h := c.held[v.id]
	if h == nil || !h.ready {
		return "loading"
	}
	return "list"
}

func (v *chatScreen) stream() {
	app, m := v.app, v.m
	c := chatOf(m)
	mdKey := func() string {
		p := app.Palette.Get()
		return v.mode() + strconv.Itoa(int(kit.Type(app).Body())) + fmt.Sprint(p.Paper) + i18n.Current()
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.DynamicOn(mdKey, func(string) {
			v.md = chatMD(app)
			v.list = nil
			switch v.mode() {
			case "gone":
				v.gone()
			case "error":
				v.center(func() {
					chatText(app, kit.Type(app).Body, chatMute(app), func() string { return c.readErr }, s.Wrap(true), s.TextAlign(s.Center))
					kit.Button(app, kit.ButtonProps{Key: v.key("retry"), Label: chatT("botchat.retry"), OnClick: func() {
						m.loadGroup(v.id, true)
						m.StartGroupPoll(v.id)
					}})
				})
			case "loading":
				v.skeleton()
			case "empty":
				v.empty()
			default:
				v.messageList()
			}
		})
	})
}

func (v *chatScreen) messageList() {
	m := v.m
	rows := func() []chatRow {
		out := chatMainRows(m, v.id)
		v.rows = out
		return out
	}
	m.post(func() { v.listRev.Set(v.listRev.Peek() + 1) })
	v.list = ui.List(rows, func(r chatRow) string { return r.Key }, func(r chatRow, _ ui.ListRow) { v.row(r) })
	v.list.FollowEnd().FollowAnimation(ui.Smooth)
	v.list.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12, 12, 8, 12))
}

func (v *chatScreen) bottom() {
	m := v.m
	c := chatOf(m)
	chatCentered(func() {
		ui.Box().Style(s.Width(s.Fill), s.Height(0), s.Position(s.Relative)).Children(func() {
			ui.Dynamic(func() {
				c.track()
				v.listRev.Get()
				peeking := c.peek != nil
				if v.list == nil || !peeking && v.list.AtEnd() {
					return
				}
				ui.Row().Style(s.Position(s.Absolute), s.Left(0), s.Right(0), s.Bottom(8), s.Justify(s.Center)).Children(func() {
					label, run := "botchat.latest", v.toLatest
					if peeking {
						label, run = "botchat.peekBack", v.unpeek
					}
					v.jump(chatT(label), run)
				})
			})
		})
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 8, 4, 8), s.Gap(4)).Children(func() {
			v.activity()
			ui.Show(func() bool { return m.Thread.Get().Group.ID == v.id }, func() { v.composer() })
		})
	})
}

func (v *chatScreen) jump(label func() string, run func()) {
	app := v.app
	hovered := ui.NewSignal(false)
	ui.Row().Key(v.key("jump")).Style(
		s.Height(32), s.Padding(0, 16, 0, 12), s.Gap(4), s.Radius(8), s.Align(s.Center), s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Inset
			}
			return app.Palette.Get().Surface
		}),
	).Role(ui.RoleButton).Label(label).Focusable().OnHover(hovered.Set).OnClick(run).Children(func() {
		chatMark(app, chatArrowDown, 14, chatMute(app))
		chatText(app, kit.Type(app).Meta, chatInk(app), label, s.FontWeight(s.Medium))
	})
}

func (v *chatScreen) activity() {
	app, m := v.app, v.m
	ui.Dynamic(func() {
		th := m.Thread.Get()
		if th.Group.ID != v.id {
			return
		}
		turn := th.Turn
		if turn != nil && turn.Thread != v.thread {
			turn = nil
		}
		runs := th.Runs
		if v.thread != "" {
			runs = nil
		}
		list := chatTyping(turn, runs)
		if len(list) == 0 {
			return
		}
		label := func() string {
			switch len(list) {
			case 1:
				return chatFill(i18n.T("botchat.actTyping"), "name", list[0].Name)
			case 2:
				return chatFill(i18n.T("botchat.actTwo"), "a", list[0].Name, "b", list[1].Name)
			}
			return chatFill(i18n.T("botchat.actMany"), "a", list[0].Name, "count", itoa(len(list)-1))
		}
		seqOf := func(member GroupMember) int {
			for _, r := range th.Runs {
				if r.Member.TaskID == member.TaskID {
					return r.Trigger
				}
			}
			if turn != nil {
				return turn.Seq
			}
			return 0
		}
		hovered := ui.NewSignal(false)
		row := ui.Row().Key(v.key("activity")).Style(
			s.Height(28), s.Gap(8), s.Padding(2, 8, 2, 4), s.Margin(0, 12), s.Radius(999), s.Align(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).PopoverMenuButton(func(menu *ui.Menu) {
			for _, member := range list {
				member := member
				menu.Item(chatFill(i18n.Peek("botchat.stopOne"), "name", member.Name)).OnClick(func() { v.stopMember(seqOf(member), member) })
			}
			if turn != nil && groupBusy(turn) {
				menu.Item(i18n.Peek("botchat.stopAll")).Danger().OnClick(func() { v.stopAll(turn.Seq) })
			}
		}).Role(ui.RoleButton).Label(label)
		row.Children(func() {
			chatFaceStack(app, m, list, 20)
			chatText(app, kit.Type(app).Meta, chatMute(app), label, s.SingleLine(true), s.MinWidth(0))
			chatDots(app, chatMute(app))
		})
	})
}

func (v *chatScreen) head() {
	app, m := v.app, v.m
	group := func() (BotGroup, bool) {
		th := m.Thread.Get()
		if th.Group.ID == v.id {
			return th.Group, true
		}
		m.GroupList.Get()
		return m.findGroup(v.id)
	}
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(48), s.Padding(4, 12), s.Gap(4), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("back"), SVG: chatChevronSVG, Label: chatT("bots.backToList"), OnClick: func() { m.CloseGroup() }})
		hovered := ui.NewSignal(false)
		ui.Row().Key(v.key("title")).Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center), s.Radius(8), s.Padding(2, 4), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Role(ui.RoleButton).Label(func() string { g, _ := group(); return g.Name }).Focusable().OnHover(hovered.Set).
			OnClick(func() { chatSide(m, "members") }).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
				chatText(app, kit.Type(app).Title, chatInk(app), func() string { g, _ := group(); return g.Name }, s.FontWeight(s.Semibold), s.SingleLine(true))
				ui.Dynamic(func() {
					g, ok := group()
					if !ok {
						return
					}
					m.LookRev.Get()
					ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
						chatFaceStack(app, m, g.Members, 16)
						chatText(app, kit.Type(app).Meta, chatSub(app), func() string { return chatFill(i18n.T("botchat.groupSub"), "count", itoa(len(g.Members))) }, s.SingleLine(true))
					})
				})
			})
		})
		ui.Dynamic(func() {
			c := chatOf(m)
			c.track()
			board := m.Board.Get()
			todo, open := 0, 0
			for _, item := range board.Items {
				if item.Done == nil {
					open++
					if item.Kind == "todo" {
						todo++
					}
				}
			}
			if open == 0 {
				return
			}
			label := func() string {
				if todo > 0 {
					return chatFill(i18n.T("botchat.boardTodoCount"), "count", itoa(todo))
				}
				return chatFill(i18n.T("botchat.boardNoted"), "count", itoa(open))
			}
			hover := ui.NewSignal(false)
			ui.Row().Key(v.key("board-chip")).Style(s.Height(28), s.Padding(0, 8), s.Gap(4), s.Radius(8), s.Align(s.Center), s.NoShrink(true), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hover.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).Role(ui.RoleButton).Label(label).Tooltip(chatT("botchat.sideBoard")).Focusable().OnHover(hover.Set).
				OnClick(func() { chatSide(m, "board") }).Children(func() {
				icons.Icon("layout-kanban").Style(s.Width(16), s.Height(16), s.TextColor(chatMute(app)))
				chatText(app, kit.Type(app).Meta, chatMute(app), label)
			})
		})
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("search"), Icon: "search", Label: chatT("botchat.searchOpen"), OnClick: func() { chatSide(m, "search") }})
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("side"), Icon: "layout-sidebar-right", Label: chatT("botchat.sidePanel"),
			Active: func() bool { return m.SideOpen.Get() },
			OnClick: func() {
				c := chatOf(m)
				open := !m.SideOpen.Peek()
				c.sideWanted = open
				if !open {
					m.SideOpen.Set(false)
					return
				}
				tab := m.SideTab.Peek()
				if tab == "" {
					tab = "members"
				}
				openSide(m, tab)
			}})
		kit.MoreMenu(app, v.key("more"), chatT("botchat.groupActions"), func() []kit.MenuAction {
			items := []kit.MenuAction{
				{Label: i18n.Peek("botchat.searchOpen"), Run: func() { chatSide(m, "search") }},
				{Label: i18n.Peek("botchat.sideTitle"), Run: func() { chatSide(m, "members") }},
				{Label: i18n.Peek("botchat.sideBoard"), Run: func() { chatSide(m, "board") }},
			}
			th := m.Thread.Peek()
			if g := th.Group; g.ID == v.id && !chatLocked(m, v.id) {
				items = append(items, groupMenuItems(app, m, g)...)
			}
			return items
		})
	})
}

func chatLocked(m *Model, id string) bool {
	th := m.Thread.Peek()
	return groupBusy(th.Turn) || chatOf(m).stale(id)
}

func (v *chatScreen) center(fn func()) {
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0), s.Align(s.Center), s.Justify(s.Center), s.Gap(12), s.Padding(24)).Children(fn)
}

func (v *chatScreen) gone() {
	app, m := v.app, v.m
	v.center(func() {
		chatText(app, kit.Type(app).Body, chatMute(app), chatT("botchat.groupGone"), s.Wrap(true), s.TextAlign(s.Center), s.MaxWidth(320))
		text := m.draft(v.draftKey()).Peek()
		if strings.TrimSpace(text) == "" {
			return
		}
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(320), s.Gap(8), s.Align(s.Center)).Children(func() {
			chatHint(app, chatT("botchat.goneDraft"))
			ui.Text(text).Selectable().Style(
				s.Width(s.Fill), s.Padding(8, 16), s.Radius(12), s.Wrap(true), s.FontSize(kit.Type(app).Body), s.TextColor(chatInk(app)),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			)
			kit.Button(app, kit.ButtonProps{Key: v.key("copy-gone"), Label: chatT("botchat.copy"), OnClick: func() {
				if c := ui.Current(); c != nil {
					c.WriteClipboard(text)
					m.chatToast("", i18n.Peek("botchat.copied"))
				}
			}})
		})
	})
}

func (v *chatScreen) skeleton() {
	app := v.app
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12)).Children(func() {
		chatCentered(func() {
			widths := []float32{0.6, 0.85, 0.4, 0.75, 0.55, 0.7}
			for _, w := range widths {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Padding(8), s.Align(s.Center)).Children(func() {
					bar := func() s.Color { return app.Palette.Get().Inset }
					ui.Box().Style(s.Width(32), s.Height(32), s.Radius(16), s.Background(bar))
					ui.Box().Style(s.Width(s.Percent(w*80)), s.Height(14), s.Radius(6), s.Background(bar))
				})
			}
		})
	})
}

func (v *chatScreen) empty() {
	app, m := v.app, v.m
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Align(s.Center), s.Overflow(s.Scroll), s.Padding(40, 16)).Children(func() {
		ui.Dynamic(func() {
			th := m.Thread.Get()
			m.LookRev.Get()
			group := th.Group
			var first *GroupMember
			off := false
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(448), s.Gap(16), s.Align(s.Center)).Children(func() {
				ui.Row().Style(s.Gap(16), s.Wrap(true), s.Justify(s.Center)).Children(func() {
					for _, member := range group.Members {
						member := member
						_, ok := chatMemberTask(m, member)
						if ok && first == nil {
							first = &member
						}
						off = off || !ok
						ui.Column().Style(s.Width(64), s.Gap(4), s.Align(s.Center)).Children(func() {
							chatFace(app, m, member, 40, false)
							chatText(app, kit.Type(app).Meta, chatInk(app), kit.Fixed(member.Name), s.SingleLine(true), s.MaxWidth(64))
							if !ok {
								chatHint(app, chatT("botchat.memberUnavailable"))
							}
						})
					}
				})
				chatText(app, kit.Type(app).Body, chatMute(app), chatT("botchat.emptyHow"), s.Wrap(true), s.TextAlign(s.Center))
				ui.Row().Style(s.Gap(8), s.Wrap(true), s.Justify(s.Center)).Children(func() {
					examples := []func() string{chatT("botchat.exampleAll")}
					if first != nil {
						handle := first.Handle
						examples = append(examples, func() string { return chatFill(i18n.T("botchat.exampleOne"), "handle", handle) })
					}
					for i, label := range examples {
						label := label
						hovered := ui.NewSignal(false)
						ui.Row().Key(v.key("example:"+itoa(i))).Style(s.Padding(6, 12), s.Radius(999), s.BorderWidth(1), s.Cursor(s.CursorPointer),
							s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							s.Background(func() s.Color {
								if hovered.Get() {
									return app.Palette.Get().Hover
								}
								return s.Transparent
							}),
						).Role(ui.RoleButton).Label(label).Focusable().OnHover(hovered.Set).OnClick(func() { v.fill(label()) }).Children(func() {
							chatText(app, kit.Type(app).Meta, chatInk(app), label, s.Wrap(true))
						})
					}
				})
				if off {
					kit.Link(app, v.key("edit-group"), chatT("bots.editGroup"), func() { openGroupDialog(app, m, v.id, nil) })
				}
			})
		})
	})
}

func (v *chatScreen) fill(text string) {
	m := v.m
	c := chatOf(m)
	key := v.draftKey()
	draft := m.draft(key)
	now := strings.TrimRight(draft.Peek(), " \n\t")
	if now != "" {
		text = now + " " + text
	}
	draft.Set(text)
	c.focusKey = key
	c.bump()
}
