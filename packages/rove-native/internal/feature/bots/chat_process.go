package bots

import (
	"context"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const chatProcessPage = 60

func chatProcessPane(app *state.App, m *Model, groupID, taskID string) {
	messages := ui.NewSignalFunc([]bridge.RawMessage(nil), nil)
	loaded := ui.NewSignal(false)
	failed := ui.NewSignal("")
	inflight, again := false, false
	var load func()
	load = func() {
		if inflight {
			again = true
			return
		}
		inflight = true
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var read bridge.TranscriptRead
			err := m.do(ctx, "output.read", map[string]any{"taskId": taskID, "tab": "grp-" + groupID, "limit": chatProcessPage}, &read)
			m.post(func() {
				inflight = false
				loaded.Set(true)
				if err != nil {
					failed.Set(kit.ErrorText(err))
				} else {
					failed.Set("")
					if read.History != nil {
						messages.Set(read.History.Messages)
					}
				}
				if again {
					again = false
					load()
				}
			})
		}()
	}
	ui.Watch(func() string {
		th := m.Thread.Get()
		key := itoa(len(m.History.Get()))
		for _, r := range th.Runs {
			if r.Member.TaskID == taskID && r.Working {
				key += "working"
			}
		}
		if th.Turn != nil {
			size := 0
			for _, r := range th.Turn.Replies {
				size += len(r.Text)
			}
			key += ":" + itoa(th.Turn.Seq) + ":" + itoa(size)
		}
		return key
	}, func(string, string) { load() })
	md := chatMD(app)
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0)).Children(func() {
		ui.Dynamic(func() {
			th := m.Thread.Get()
			i := slices.IndexFunc(th.Group.Members, func(g GroupMember) bool { return g.TaskID == taskID })
			if _, ok := chatMemberTask(m, GroupMember{TaskID: taskID}); i < 0 || !ok {
				chatText(app, kit.Type(app).Body, chatMute(app), chatT("botchat.memberUnavailable"), s.Padding(16), s.Wrap(true))
				return
			}
			member := th.Group.Members[i]
			ui.Row().Style(s.Width(s.Fill), s.MinHeight(40), s.Padding(0, 16), s.Gap(8), s.Align(s.Center), s.NoShrink(true),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
				chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(member.Name), s.FontWeight(s.Medium), s.SingleLine(true), s.Grow(1), s.MinWidth(0))
				r := slices.IndexFunc(th.Runs, func(r GroupRun) bool { return r.Member.TaskID == taskID })
				if r < 0 || !th.Runs[r].Working {
					return
				}
				run := th.Runs[r]
				success := func() s.Color { return app.Palette.Get().Success }
				key := "bots.memberTyping"
				if !run.Typing {
					key = "botchat.memberWorking"
				}
				chatText(app, kit.Type(app).Meta, success, chatT(key), s.SingleLine(true))
				chatDots(app, success)
				kit.Link(app, "chat-process-stop", chatT("botchat.stopReplies"), func() {
					newChatScreen(app, m, groupID).stopMember(run.Trigger, member)
				}).Label(chatFill(i18n.T("botchat.stopOne"), "name", member.Name))
			})
		})
		ui.ScrollView().Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(12, 16), s.Gap(10)).Children(func() {
				ui.Dynamic(func() {
					list := messages.Get()
					if msg := failed.Get(); msg != "" {
						chatErrorLine(app, kit.Fixed(msg))
						kit.Link(app, "chat-process-retry", chatT("botchat.retry"), load)
					}
					if !loaded.Get() {
						ui.Box().Style(s.Width(s.Percent(70)), s.Height(12), s.Radius(4), s.Background(func() s.Color { return app.Palette.Get().Inset }))
						return
					}
					for _, msg := range list {
						chatProcessMessage(app, msg, md)
					}
				})
			})
		})
	})
}

func chatProcessMessage(app *state.App, msg bridge.RawMessage, md *markdown.Options) {
	for _, block := range msg.Blocks {
		switch {
		case block.Type == "text" && msg.Role == "user":
			ui.Text(block.Text).Selectable().Style(s.Width(s.Fill), s.Padding(8, 12), s.Radius(10), s.Wrap(true), s.FontSize(kit.Type(app).Body),
				s.TextColor(chatInk(app)), s.Background(func() s.Color { return app.Palette.Get().Inset }))
		case block.Type == "text":
			markdown.View(block.Text, md)
		case block.Name != "":
			input := strings.Join(strings.Fields(string(block.Input)), " ")
			chatText(app, kit.Type(app).Meta, chatSub(app), kit.Fixed(block.Name+" "+truncateRunes(input, 200)), s.SingleLine(true))
		}
	}
}
