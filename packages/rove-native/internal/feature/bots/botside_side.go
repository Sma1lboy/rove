package bots

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func openSide(m *Model, tab string) {
	id := m.GroupID.Peek()
	if tab == "" {
		m.SideOpen.Set(!m.SideOpen.Peek())
		return
	}
	if tab != "threads" {
		botsideCloseThread(m)
	}
	m.SideTab.Set(tab)
	m.SideOpen.Set(true)
	if id == "" {
		return
	}
	switch tab {
	case "board", "members":
		m.loadBoard(id)
		m.loadThreads(id)
	case "threads":
		m.loadThreads(id)
	}
}

func botsideCloseThread(m *Model) {
	botside(m).threadRoot.Set("")
	botside(m).target.Set("")
	if m.ThreadRoot.Peek() != "" {
		m.CloseThread()
	}
}

func openGroupThread(m *Model, root, ref string) {
	st := botside(m)
	m.GroupErr.Set("")
	st.threadRoot.Set(root)
	st.target.Set(ref)
	m.SideTab.Set("threads")
	m.SideOpen.Set(true)
}

func botsideThreadRoot(m *Model) string {
	if root := botside(m).threadRoot.Get(); root != "" {
		return root
	}
	return m.ThreadRoot.Get()
}

func botsidePaneKey(m *Model) string {
	tab := m.SideTab.Get()
	if strings.HasPrefix(tab, "process:") {
		return tab
	}
	switch tab {
	case "threads":
		if root := botsideThreadRoot(m); root != "" {
			return "thread:" + root
		}
		return "home"
	case "search":
		return "search"
	}
	return "home"
}

func groupSidePane(app *state.App, m *Model, groupID string) {
	botsideBind(m)
	botsideLoadOwner(app, m)
	ui.Show(m.SideOpen.Get, func() {
		ui.Watch(func() string { return botsideCue(m) }, func(_, _ string) {
			if m.GroupID.Peek() == groupID && m.SideOpen.Peek() {
				m.loadBoard(groupID)
				m.loadThreads(groupID)
			}
		})
		ui.Column().Style(
			s.Width(320), s.NoShrink(true), s.Height(s.Fill), s.MinHeight(0),
			s.BorderWidth(0, 0, 0, 1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Label(btf("botside.sidePanel")).Children(func() {
			botsideSideHead(app, m)
			ui.DynamicOn(func() string { return botsidePaneKey(m) }, func(key string) {
				switch {
				case strings.HasPrefix(key, "thread:"):
					botsideThreadPane(app, m, groupID, strings.TrimPrefix(key, "thread:"))
				case strings.HasPrefix(key, "process:"):
					chatProcessPane(app, m, groupID, strings.TrimPrefix(key, "process:"))
				case key == "search":
					botsideSearchPane(app, m, groupID)
				default:
					botsideHome(app, m, groupID)
				}
			})
		})
	})
}

func botsideCue(m *Model) string {
	th := m.Thread.Get()
	if th.Turn == nil {
		return "0"
	}
	done, board := 0, 0
	for _, r := range th.Turn.Replies {
		if r.State != "pending" {
			done++
		}
		board += len(r.Board)
	}
	return itoa(th.Turn.Seq) + ":" + itoa(done) + ":" + itoa(board)
}

func botsideSideHead(app *state.App, m *Model) {
	sz := kit.Type(app)
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(48), s.Padding(4, 16), s.Gap(4), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Show(func() bool { return botsidePaneKey(m) != "home" }, func() {
			kit.IconButton(app, kit.IconButtonProps{Key: "botside-side-back", Icon: "chevron-left", Label: btf("botside.sideBack"), OnClick: func() {
				if tab := m.SideTab.Peek(); tab == "search" || strings.HasPrefix(tab, "process:") {
					m.SideTab.Set("members")
				} else {
					botsideCloseThread(m)
					m.SideTab.Set("members")
				}
			}})
		})
		botsideText(app, func() string {
			switch key := botsidePaneKey(m); {
			case key == "search":
				return i18n.T("botside.searchTitle")
			case strings.HasPrefix(key, "process:"):
				return i18n.T("botside.processTitle")
			case key != "home":
				return i18n.T("bots.threadTitle")
			}
			return i18n.T("botside.sideTitle")
		}, sz.Title, botsideInk, s.FontWeight(s.Semibold), s.Grow(1), s.MinWidth(0), s.SingleLine(true))
		kit.IconButton(app, kit.IconButtonProps{Key: "botside-side-close", Icon: "close", Label: btf("botside.sideClose"), OnClick: func() { m.SideOpen.Set(false) }})
	})
}

func botsideHome(app *state.App, m *Model, id string) {
	var board ui.Element
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 16, 0)).Children(func() {
			botsideMembers(app, m, id)
			board = botsideBoard(app, m, id)
			botsideThreadList(app, m, id)
			botsideManage(app, m, id)
		})
	})
	if m.SideTab.Peek() == "board" {
		board.ScrollIntoView(ui.ScrollIntoViewOptions{Align: s.Start})
	}
	ui.Watch(m.SideTab.Get, func(tab, prev string) {
		if tab == "board" && prev != "" {
			board.ScrollIntoView(ui.ScrollIntoViewOptions{Align: s.Start})
		}
	})
}

func botsideSection(body func()) ui.Element {
	return ui.Column().Style(s.Width(s.Fill), s.Padding(16, 12, 0, 12), s.Gap(4), s.NoShrink(true)).Children(body)
}

func botsideHead(app *state.App, title func() string, count func() string, extra func()) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center), s.Margin(0, 0, 4, 0)).Children(func() {
		botsideText(app, title, sz.Meta, botsideMuted, s.FontWeight(s.Medium))
		if count != nil {
			botsideText(app, count, sz.Meta, botsideMuted)
		}
		ui.Box().Style(s.Grow(1))
		if extra != nil {
			extra()
		}
	})
}

func botsideThreadList(app *state.App, m *Model, id string) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Dynamic(func() {
			list := m.ThreadList.Get()
			if len(list) == 0 || m.GroupID.Get() != id {
				return
			}
			botsideSection(func() {
				botsideHead(app, btf("bots.sideThreads"), kit.Fixed(itoa(len(list))), nil)
				for _, item := range list {
					th := item
					hovered := ui.NewSignal(false)
					who, excerpt := i18n.T("bots.you"), ""
					if th.Quote != nil {
						excerpt = th.Quote.Excerpt
						if th.Quote.Member != nil {
							who = th.Quote.Member.Name
						}
					}
					replies := "botside.replyMany"
					if th.Count == 1 {
						replies = "botside.replyOne"
					}
					open := func() { openGroupThread(m, th.Root, "") }
					ui.Column().Style(
						s.Width(s.Fill), s.Padding(8), s.Radius(8), s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Key("botside-thread:" + th.Root).Role(ui.RoleButton).Label(who + ": " + excerpt).Focusable().
						OnHover(hovered.Set).OnClick(open).OnKey(func(ev ui.KeyEvent) bool {
						if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
							return false
						}
						open()
						return true
					}).Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
							botsideText(app, kit.Fixed(who), sz.Body, botsideInk, s.FontWeight(s.Medium), s.SingleLine(true), s.MinWidth(0))
							botsideText(app, kit.Fixed(bt(replies, "count", itoa(th.Count))+" · "+botsideStamp(th.At)), sz.Meta, botsideSubtle, s.NoShrink(true))
						})
						botsideText(app, kit.Fixed(excerpt), sz.Meta, botsideMuted, s.SingleLine(true), s.Width(s.Fill))
					})
				}
			})
		})
	})
}

func botsideLocked(m *Model, id string) bool {
	th := m.Thread.Get()
	return th.Group.ID != id || groupBusy(th.Turn)
}

func botsideManage(app *state.App, m *Model, id string) {
	sz := kit.Type(app)
	st := botside(m)
	botsideSection(func() {
		botsideHead(app, btf("botside.sideManage"), nil, nil)
		ui.Row().Style(s.Gap(4), s.Align(s.Center), s.Cursor(s.CursorPointer), s.Padding(2, 0)).
			Key("botside-rules").Role(ui.RoleButton).Label(btf("botside.sideRules")).Focusable().
			OnClick(func() { st.rulesOpen.Set(!st.rulesOpen.Peek()) }).OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
				return false
			}
			st.rulesOpen.Set(!st.rulesOpen.Peek())
			return true
		}).Children(func() {
			ui.Dynamic(func() {
				name := "chevron-right"
				if st.rulesOpen.Get() {
					name = "chevron-down"
				}
				botsideIcon(app, name, 12, botsideMuted)
			})
			botsideText(app, btf("botside.sideRules"), sz.Meta, botsideMuted)
		})
		ui.Show(st.rulesOpen.Get, func() {
			botsideText(app, btf("botside.groupRules"), sz.Meta, botsideMuted, s.Wrap(true), s.Padding(8, 0, 0, 16))
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Padding(8, 0, 0, 0)).Children(func() {
			locked := func() bool { return botsideLocked(m, id) }
			kit.Button(app, kit.ButtonProps{Key: "botside-edit", Label: btf("bots.editGroup"), Disabled: locked,
				OnClick: func() { openGroupDialog(app, m, id, nil) }})
			kit.Button(app, kit.ButtonProps{Key: "botside-dissolve", Label: btf("bots.dissolve"), Tone: kit.DangerQuiet, Disabled: locked,
				OnClick: func() {
					if g, ok := botsideFindGroup(m, id); ok {
						botsideAskDissolve(m, g)
					}
				}})
		})
	})
}
