package bots

import (
	"context"
	"slices"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

func chatCard(v *chatScreen) s.Attr {
	app := v.app
	return s.Of(
		s.Width(s.Fill), s.MaxWidth(512), s.Padding(12), s.Gap(4), s.Radius(12), s.Margin(8, 0, 0, 0),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	)
}

func (v *chatScreen) askCard(msg chatMsg, ask HeadlessAsk) {
	app, m := v.app, v.m
	if msg.Who == nil {
		return
	}
	lock := "answer:" + ask.ID
	busy := func() bool { m.Busy.Get(); return m.BusyPeek(lock) }
	answer := func(key string) {
		v.send(lock, "bots.groupAnswer", map[string]any{"id": v.id, "seq": msg.Seq, "member": msg.Who.TaskID, "askId": ask.ID, "key": key}, func(err error) {
			if err != nil {
				m.chatToast("error", i18n.Peek("botchat.answerGone"))
			}
			m.loadGroup(v.id, false)
		})
	}
	ui.Column().Key(v.key("ask:"+ask.ID)).Style(chatCard(v), s.Gap(6)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(ask.Title), s.FontWeight(s.Semibold), s.Wrap(true), s.Grow(1), s.MinWidth(0))
			if !slices.ContainsFunc(ask.Options, func(o AskOption) bool { return o.Key == "deny" }) {
				kit.IconButton(app, kit.IconButtonProps{Key: v.key("skip:" + ask.ID), Icon: "close", Size: 20, IconSize: 12, Label: chatT("botchat.skip"), Disabled: busy, OnClick: func() { answer("deny") }})
			}
		})
		if len(ask.Steps) > 0 {
			ui.Row().Style(s.Gap(4), s.Wrap(true)).Children(func() {
				for i, step := range ask.Steps {
					label := step.Label
					if step.Done {
						label = "✓ " + label
					}
					kit.Button(app, kit.ButtonProps{Key: v.key("step:" + ask.ID + ":" + strconv.Itoa(i)), Label: kit.Fixed(label), Tone: kit.PrimaryIf(step.Current), Disabled: busy,
						OnClick: func() { answer("step:" + strconv.Itoa(i)) }})
				}
			})
		}
		if len(ask.Body) > 0 {
			for _, line := range ask.Body {
				chatHint(app, kit.Fixed(line))
			}
		}
		for _, opt := range ask.Options {
			hovered := ui.NewSignal(false)
			row := ui.Column().Key(v.key("option:"+ask.ID+":"+opt.Key)).Style(
				s.Width(s.Fill), s.Padding(10, 12), s.Gap(2), s.Radius(8), s.Cursor(s.CursorPointer), s.MinHeight(36),
				s.Background(func() s.Color {
					if hovered.Get() && !busy() {
						return app.Palette.Get().Hover
					}
					return app.Palette.Get().Inset
				}),
				s.Opacity(func() float32 {
					if busy() {
						return 0.7
					}
					return 1
				}),
			).Role(ui.RoleButton).Label(kit.Fixed(opt.Label)).Focusable().OnHover(hovered.Set).OnClick(func() {
				if !m.BusyPeek(lock) {
					answer(opt.Key)
				}
			})
			row.Children(func() {
				chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(opt.Label), s.Wrap(true))
				if opt.Detail != "" {
					chatHint(app, kit.Fixed(opt.Detail))
				}
			})
		}
	})
}

var chatKinds = map[string]string{"point": "botchat.boardPoint", "todo": "botchat.boardTodo", "decision": "botchat.boardDecision", "link": "botchat.boardLink"}

func (v *chatScreen) offerCard(msg chatMsg) {
	app, m, offer := v.app, v.m, msg.Offer
	c := chatOf(m)
	if offer.Closed != "" {
		chatHint(app, chatT("botchat.offerDeclined"), s.Padding(4, 0, 0, 0))
		return
	}
	off := func(i int) bool { c.track(); return c.offerOff[msg.Ref][i] }
	picks := func() []int {
		var out []int
		for i := range offer.Items {
			if !c.offerOff[msg.Ref][i] {
				out = append(out, i)
			}
		}
		return out
	}
	name := ""
	if msg.Who != nil {
		name = msg.Who.Name
	}
	lock := "offer:" + v.id
	busy := func() bool { m.Busy.Get(); return m.BusyPeek(lock) }
	take := func(list []int) {
		op, args := "bots.offerDecline", map[string]any{"id": v.id, "ref": msg.Ref}
		if list != nil {
			op, args["picks"] = "bots.offerTake", list
		}
		var reply chatTaken
		v.sendInto(lock, op, args, &reply, func(err error) {
			if err != nil {
				m.chatToast("error", i18n.Peek("botchat.offerBusy"))
			} else if list != nil {
				m.chatToastTook(reply)
			}
			m.loadGroup(v.id, false)
			m.chatLoad(v.id, msg.Seq+1)
		})
	}
	ui.Column().Key(v.key("offer:" + msg.Ref)).Style(chatCard(v)).Children(func() {
		title := "botchat.offerTitle"
		if offer.Full {
			title = "botchat.offerFull"
		}
		chatHint(app, func() string { return chatFill(i18n.T(title), "name", name) })
		for i, item := range offer.Items {
			hovered := ui.NewSignal(false)
			ui.Row().Key(v.key("offer-item:"+msg.Ref+":"+strconv.Itoa(i))).Style(
				s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.Align(s.Center), s.Radius(8), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if !off(i) {
						return app.Palette.Get().AccentSoft
					}
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).Role(ui.RoleCheckBox).Label(kit.Fixed(item.Text)).Focusable().OnHover(hovered.Set).OnClick(func() {
				if c.offerOff[msg.Ref] == nil {
					c.offerOff[msg.Ref] = map[int]bool{}
				}
				c.offerOff[msg.Ref][i] = !c.offerOff[msg.Ref][i]
				c.bump()
			}).Children(func() {
				ui.Box().Style(
					s.Width(16), s.Height(16), s.Radius(4), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center), s.BorderWidth(1),
					s.BorderColor(func() s.Color {
						if off(i) {
							return app.Palette.Get().Line
						}
						return app.Palette.Get().Accent
					}),
					s.Background(func() s.Color {
						if off(i) {
							return s.Transparent
						}
						return app.Palette.Get().Accent
					}),
				).Children(func() {
					ui.Show(func() bool { return !off(i) }, func() {
						icons.Icon("check").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
					})
				})
				switch item.Kind {
				case "decision":
					chatMark(app, chatFlagSVG, 14, chatSub(app))
				case "point":
					chatMark(app, chatPointSVG, 14, chatSub(app))
				case "link":
					chatMark(app, chatLinkSVG, 14, chatSub(app))
				}
				ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
					chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(item.Text), s.Wrap(true))
					if key := chatKinds[item.Kind]; key != "" {
						chatHint(app, chatT(key))
					}
				})
			})
		}
		ui.Dynamic(func() {
			c.track()
			board := m.Board.Get()
			if board.Next == 0 && board.Items == nil {
				return
			}
			room := max(0, chatBoardItems-len(board.Items))
			if room >= len(picks()) || offer.Full && room == 0 {
				return
			}
			key := "botchat.offerNoRoom"
			if room > 0 {
				key = "botchat.offerRoom"
			}
			chatText(app, kit.Type(app).Meta, func() s.Color { return app.Palette.Get().Warning }, func() string { return chatFill(i18n.T(key), "count", strconv.Itoa(room)) }, s.Wrap(true))
		})
		ui.Row().Style(s.Gap(8), s.Padding(4, 0, 0, 0)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: v.key("offer-add:" + msg.Ref), Tone: kit.Primary,
				Label: func() string {
					c.track()
					return chatFill(i18n.T("botchat.offerAdd"), "count", strconv.Itoa(len(picks())))
				},
				Disabled: func() bool { c.track(); return busy() || len(picks()) == 0 },
				OnClick:  func() { take(picks()) }})
			kit.Button(app, kit.ButtonProps{Key: v.key("offer-skip:" + msg.Ref), Label: chatT("botchat.offerSkip"), Disabled: busy, OnClick: func() { take(nil) }})
		})
	})
}

type chatTaken struct {
	Added []string `json:"added"`
	Same  []string `json:"same"`
	Left  int      `json:"left"`
}

func (m *Model) chatToastTook(t chatTaken) {
	var parts []string
	if len(t.Added) > 0 || len(t.Same) == 0 && t.Left == 0 {
		parts = append(parts, chatFill(i18n.Peek("botchat.offerAdded"), "count", strconv.Itoa(len(t.Added))))
	}
	if len(t.Same) > 0 {
		parts = append(parts, chatFill(i18n.Peek("botchat.offerSame"), "count", strconv.Itoa(len(t.Same))))
	}
	kind := ""
	if t.Left > 0 {
		kind = "error"
		parts = append(parts, chatFill(i18n.Peek("botchat.offerLeft"), "count", strconv.Itoa(t.Left)))
	}
	text := ""
	for i, p := range parts {
		if i > 0 {
			text += " · "
		}
		text += p
	}
	m.chatToast(kind, text)
}

func (v *chatScreen) sendInto(lock, op string, args, out any, done func(error)) {
	m := v.m
	if !m.claim(lock) {
		return
	}
	m.setBusy(lock, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, op, args, out)
		m.post(func() {
			m.release(lock)
			m.setBusy(lock, false)
			done(err)
		})
	}()
}

func (v *chatScreen) send(lock, op string, args any, done func(error)) {
	v.sendInto(lock, op, args, nil, done)
}
