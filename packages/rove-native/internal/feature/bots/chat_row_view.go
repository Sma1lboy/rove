package bots

import (
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

func (v *chatScreen) row(r chatRow) {
	chatCentered(func() {
		switch r.Kind {
		case "older":
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				kit.Link(v.app, v.key("older"), chatT("botchat.older"), func() { v.m.chatOlder(v.id) })
			})
		case "newer":
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				kit.Link(v.app, v.key("newer"), chatT("botchat.peekNewer"), func() { v.m.chatPeekMore(v.id, false) })
			})
		case "day":
			chatHint(v.app, kit.Fixed(r.Note), s.Width(s.Fill), s.TextAlign(s.Center), s.Padding(20, 0, 4, 0))
		case "msg":
			v.message(r)
		case "took":
			v.tookNote(r.Turn)
		case "judge":
			v.judgeNote(r.Judge)
		case "end":
			key := "botchat.fuse"
			if r.Note != "fuse" {
				key = "bots.turnStopped"
			}
			chatHint(v.app, chatT(key), s.Width(s.Fill), s.Padding(4, 0, 0, 48))
		}
	})
}

func (v *chatScreen) message(r chatRow) {
	app, m, msg := v.app, v.m, r.Msg
	c := chatOf(m)
	said := (msg.State == "said" || msg.State == "done") && msg.Text != ""
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(false)
	members := func() []GroupMember { return m.Thread.Get().Group.Members }
	top := float32(0)
	if r.Head {
		top = 12
	}
	row := ui.Row().Key(v.key("msg:"+msg.Ref)).Style(
		s.Width(s.Fill), s.Gap(8), s.Padding(top, 8, 2, 8), s.Radius(8), s.Align(s.Start), s.Position(s.Relative),
		s.Background(func() s.Color {
			c.track()
			if c.flash == msg.Ref {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
		listTransition(120*time.Millisecond),
	).OnHover(hovered.Set)
	if said {
		row.ContextMenu(func(menu *ui.Menu) { v.messageMenu(menu, msg, true) })
	}
	row.Children(func() {
		ui.Box().Style(s.Width(32), s.NoShrink(true)).Children(func() {
			if r.Head {
				v.speakerFace(msg)
			}
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Padding(0, 0, 0, 0), s.Gap(2)).Children(func() {
			if r.Head {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Baseline), s.MinHeight(20)).Children(func() {
					name := func() string {
						if msg.Who == nil {
							return i18n.T("bots.you")
						}
						return chatMemberLabel(*msg.Who)
					}
					chatText(app, kit.Type(app).Body, func() s.Color {
						if msg.Who == nil {
							return app.Palette.Get().Ink
						}
						return chatTone(app, members(), msg.Who.TaskID)
					}, name, s.FontWeight(s.Semibold), s.SingleLine(true), s.MinWidth(0))
					if msg.At > 0 {
						chatText(app, kit.Type(app).Meta, chatSub(app), kit.Fixed(chatClock(msg.At)), s.NoShrink(true))
					}
				})
			}
			if msg.Quote != nil {
				v.quoteLine(msg.Quote)
			}
			ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Padding(0, v.toolSpace(msg), 0, 0)).Children(func() {
				v.body(msg)
			})
			if msg.Ask != nil {
				v.askCard(msg, *msg.Ask)
			}
			if len(msg.Files) > 0 {
				v.files(msg.Files, msg.Who != nil)
			}
			if msg.Offer != nil {
				v.offerCard(msg)
			}
			v.metaRow(r)
		})
		if said {
			v.tools(msg, hovered, focused)
		}
		if msg.Live && msg.Who != nil {
			ui.Row().Style(s.Position(s.Absolute), s.Right(4), s.Bottom(2)).Children(func() {
				kit.IconButton(app, kit.IconButtonProps{Key: v.key("stop:" + msg.Ref), SVG: chatStopSVG, Size: 24, IconSize: 12,
					Label:   func() string { return chatFill(i18n.T("botchat.stopOne"), "name", msg.Who.Name) },
					OnClick: func() { v.stopMember(msg.Seq, *msg.Who) }})
			})
		}
	})
}

func (v *chatScreen) toolSpace(msg chatMsg) float32 {
	if msg.Text == "" {
		return 0
	}
	return 72
}

func (v *chatScreen) speakerFace(msg chatMsg) {
	app, m := v.app, v.m
	if msg.Who == nil {
		ui.Box().Key(v.key("me:"+msg.Ref)).Style(s.Width(32), s.Height(32), s.Radius(16), s.Cursor(s.CursorPointer)).
			Role(ui.RoleButton).Label(chatT("botchat.ownerFace")).Tooltip(chatT("botchat.ownerFace")).Focusable().
			OnClick(func() { botside(m).owner.open.Set(true) }).
			Children(func() { chatOwnerFace(app, m, 32, false) })
		return
	}
	chatFace(app, m, *msg.Who, 32, msg.Live)
}

func (v *chatScreen) quoteLine(q *GroupQuote) {
	app := v.app
	hovered := ui.NewSignal(false)
	who := i18n.Peek("bots.you")
	if q.Member != nil && q.Member.Name != "" {
		who = q.Member.Name
	}
	ui.Row().Key(v.key("quote:"+q.Ref)).Style(
		s.MaxWidth(s.Percent(100)), s.Gap(4), s.Align(s.Center), s.Padding(2, 0, 2, 8), s.Cursor(s.CursorPointer),
		s.BorderWidth(0, 0, 0, 2), s.BorderColor(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().Line
		}),
	).Role(ui.RoleButton).Focusable().Label(kit.Fixed(who + " " + q.Excerpt)).OnHover(hovered.Set).
		OnClick(func() { v.reveal(q.Ref) }).Children(func() {
		color := func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Muted
		}
		icons.Icon("reply").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(color))
		chatText(app, kit.Type(app).Meta, color, kit.Fixed(who), s.FontWeight(s.Medium), s.NoShrink(true))
		chatText(app, kit.Type(app).Meta, color, kit.Fixed(q.Excerpt), s.SingleLine(true), s.MinWidth(0))
	})
}

func (v *chatScreen) body(msg chatMsg) {
	app := v.app
	switch {
	case msg.Live:
		markdown.Stream(func() string { return v.liveText(msg.Ref) }, false, v.md)
		chatDots(app, chatMute(app))
	case msg.State == "stopped" && msg.Text != "":
		markdown.View(msg.Text, v.md)
		chatHint(app, chatT("botchat.cutShort"))
	case msg.State == "said" || msg.State == "done":
		if msg.Text != "" {
			markdown.View(msg.Text, v.md)
		} else if msg.Offer == nil {
			chatHint(app, chatT("botchat.wroteBoard"))
		}
	case msg.State == "stopped" || msg.State == "silent":
		key, name := "botchat.memberStopped", ""
		if msg.State == "silent" {
			key = "botchat.memberNoReply"
		}
		if msg.Who != nil {
			name = msg.Who.Name
		}
		chatHint(app, func() string { return chatFill(i18n.T(key), "name", name) })
	default:
		key := "botchat." + msg.State
		switch {
		case msg.State == "unavailable":
			key = "botchat.groupUnavailable"
		case msg.State == "failed" && slices.Contains([]string{"auth", "timeout", "declined", "quota"}, msg.Fault):
			key = "botchat.failed_" + msg.Fault
		}
		chatErrorLine(app, chatT(key))
	}
}

func (v *chatScreen) metaRow(r chatRow) {
	app, msg := v.app, r.Msg
	board := len(msg.Board) > 0 && msg.Text != ""
	if len(r.Quoted) == 0 && r.Thread == 0 && !board && len(r.Sent) == 0 {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
		if n := len(r.Quoted); n > 0 {
			label := func() string {
				if n == 1 {
					return i18n.T("botchat.replyOne")
				}
				return chatFill(i18n.T("botchat.replyMany"), "count", strconv.Itoa(n))
			}
			kit.Link(app, v.key("replies:"+msg.Ref), label, func() { v.reveal(r.Quoted[0]) })
		}
		if r.Thread > 0 {
			kit.Link(app, v.key("thread:"+msg.Ref), chatT("bots.inThread"), func() { v.openThread(msg) })
		}
		if board {
			label := func() string {
				return chatFill(i18n.T("botchat.boardCount"), "count", strconv.Itoa(len(msg.Board)))
			}
			kit.Link(app, v.key("board:"+msg.Ref), label, func() { chatSide(v.m, "board") })
		}
		for _, h := range r.Sent {
			link := kit.Link(app, v.key("sent:"+h.ID), func() string { return chatFill(i18n.T("botchat.handDone"), "where", h.Label) }, func() { v.openSent(h.ID) })
			if h.Kind == "issue" {
				link.Tooltip(h.Repo)
			} else {
				link.Tooltip(chatT("botchat.handOpen"))
			}
		}
	})
}

func (v *chatScreen) files(files []GroupFile, bot bool) {
	app, m := v.app, v.m
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true), s.Align(s.Center), s.Padding(4, 0, 0, 0)).Children(func() {
		for _, file := range files {
			if bot && file.Kind == "image" {
				ui.Dynamic(func() {
					m.GroupMediaRev.Get()
					if src := m.groupImage(file.Path); src != nil {
						ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.MaxWidth(320), s.MaxHeight(240), s.Radius(8))
						return
					}
					chatHint(app, kit.Fixed(file.Name))
				})
				continue
			}
			ui.Row().Style(
				s.Padding(2, 12), s.Gap(4), s.Radius(8), s.Align(s.Center), s.MaxWidth(s.Percent(100)),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				icons.Icon("paperclip").Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(chatMute(app)))
				chatText(app, kit.Type(app).Meta, chatMute(app), kit.Fixed(file.Name), s.SingleLine(true), s.MinWidth(0))
				if !bot && file.Kind != "text" {
					chatText(app, kit.Type(app).Meta, chatSub(app), chatT("bots.fileUnread"), s.NoShrink(true))
				}
			})
		}
	})
}

func (v *chatScreen) tools(msg chatMsg, hovered, focused *ui.Signal[bool]) {
	app := v.app
	copied := ui.NewSignal(false)
	keep := func(el ui.Element) { el.OnFocus(func(on bool) { focused.Set(on) }) }
	ui.Row().Style(
		s.Position(s.Absolute), s.Right(4), s.Bottom(2), s.Gap(2), s.Radius(999),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.Opacity(func() float32 {
			if hovered.Get() || focused.Get() {
				return 1
			}
			return 0
		}),
		listTransition(120*time.Millisecond),
	).Children(func() {
		keep(kit.IconButton(app, kit.IconButtonProps{Key: v.key("reply:" + msg.Ref), Icon: "reply", Size: 22, IconSize: 13, Label: chatT("bots.reply"), OnClick: func() { v.reply(msg) }}))
		keep(kit.IconButton(app, kit.IconButtonProps{Key: v.key("copy:" + msg.Ref), Size: 22, IconSize: 13, Label: chatT("botchat.copy"),
			IconName: func() string {
				if copied.Get() {
					return "check"
				}
				return "copy"
			},
			OnClick: func() {
				if c := ui.Current(); c != nil {
					c.WriteClipboard(msg.Text)
					copied.Set(true)
					c.After(1200*time.Millisecond, func() { copied.Set(false) })
				}
			}}))
		more := ui.Box().Style(s.Width(22), s.Height(22), s.Radius(999), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer)).
			PopoverMenuButton(func(menu *ui.Menu) { v.messageMenu(menu, msg, false) }).
			Key(v.key("more:" + msg.Ref)).Role(ui.RoleButton).Label(chatT("botchat.more")).Tooltip(chatT("botchat.more"))
		more.Children(func() {
			icons.Icon("dots").Style(s.Width(13), s.Height(13), s.TextColor(chatSub(app)))
		})
		keep(more)
	})
}

func (v *chatScreen) messageMenu(menu *ui.Menu, msg chatMsg, all bool) {
	if all {
		menu.Item(i18n.Peek("bots.reply")).OnClick(func() { v.reply(msg) })
		menu.Item(i18n.Peek("botchat.copy")).OnClick(func() {
			if c := ui.Current(); c != nil {
				c.WriteClipboard(msg.Text)
				v.m.chatToast("", i18n.Peek("botchat.copied"))
			}
		})
	}
	menu.Item(i18n.Peek("bots.openThread")).OnClick(func() { v.openThread(msg) })
	menu.Item(i18n.Peek("botchat.toBoard")).OnClick(func() { v.toBoard(msg) })
	menu.Item(i18n.Peek("botchat.hand")).OnClick(func() { chatHandOff(v.m, HandoffSource{From: msg.Ref, Text: msg.Text}) })
}

func (v *chatScreen) tookNote(turn GroupTurn) {
	app := v.app
	took := turn.Took
	name := ""
	if took.Member != nil {
		name = took.Member.Name
	}
	text := func() string {
		switch took.State {
		case "added":
			var parts []string
			if len(took.Board) > 0 || took.Left == 0 {
				parts = append(parts, chatFill(i18n.T("botchat.tookAdded"), "name", name, "count", strconv.Itoa(len(took.Board))))
			}
			if took.Left > 0 {
				parts = append(parts, chatFill(i18n.T("botchat.tookLeft"), "count", strconv.Itoa(took.Left)))
			}
			return strings.Join(parts, " ")
		case "declined":
			return i18n.T("botchat.tookDeclined")
		}
		return i18n.T("botchat.tookUnclear")
	}
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center), s.Padding(4, 8, 0, 48)).Children(func() {
		chatHint(app, text, s.MinWidth(0))
		if took.State == "added" && len(took.Board) > 0 {
			kit.Link(app, v.key("took:"+strconv.Itoa(turn.Seq)), chatT("botchat.tookView"), func() { chatSide(v.m, "board") })
		}
	})
}

func (v *chatScreen) judgeNote(list []chatJudge) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(4, 8, 0, 50)).Children(func() {
		for _, j := range list {
			names := make([]string, len(j.Members))
			for i, m := range j.Members {
				names[i] = m.Name
			}
			chatErrorLine(v.app, func() string {
				return chatFill(i18n.T("botchat.judgeFailed_"+j.Fault), "names", strings.Join(names, ", "))
			})
		}
	})
}
