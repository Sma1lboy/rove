package bots

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

func (v *chatScreen) replyPreview() {
	app, m := v.app, v.m
	c := chatOf(m)
	key := v.draftKey()
	reply := c.replies[key]
	if reply == nil {
		return
	}
	who := i18n.T("bots.you")
	if reply.Member != nil {
		who = reply.Member.Name
	}
	ui.Row().Key(v.key("replying")).Style(
		s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Padding(4, 4, 4, 8), s.Margin(0, 4, 4, 4), s.Radius(8),
		s.Background(func() s.Color { return app.Palette.Get().Hover }),
	).Children(func() {
		icons.Icon("reply").Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(chatMute(app)))
		chatText(app, kit.Type(app).Meta, chatInk(app), kit.Fixed(chatFill(i18n.T("bots.replyingTo"), "name", who)), s.FontWeight(s.Medium), s.NoShrink(true))
		chatText(app, kit.Type(app).Meta, chatMute(app), kit.Fixed(chatExcerpt(reply.Excerpt)), s.SingleLine(true), s.Grow(1), s.MinWidth(0))
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("cancel-reply"), Icon: "close", Size: 24, IconSize: 12, Label: chatT("bots.cancelReply"), OnClick: func() {
			delete(c.replies, key)
			c.bump()
		}})
	})
}

func (v *chatScreen) cancelQueued(item GroupQueued, then func()) {
	m := v.m
	v.sendInto("cancel:"+item.ID, "bots.groupCancel", map[string]any{"id": v.id, "queued": item.ID}, nil, func(err error) {
		if err != nil {
			key := "botchat.queueCancelFailed"
			if strings.Contains(kit.ErrorText(err), "Already sent") {
				key = "botchat.queueGone"
			}
			m.chatToast("error", i18n.Peek(key))
		}
		m.loadGroup(v.id, false)
		if then != nil && err == nil {
			then()
		} else {
			chatOf(m).editing = ""
		}
	})
}

func (v *chatScreen) editQueued(item GroupQueued) {
	m := v.m
	c := chatOf(m)
	key := v.draftKey()
	if c.editing == item.ID {
		return
	}
	if c.editing != "" || strings.TrimSpace(m.draft(key).Peek()) != "" || len(c.files[key]) > 0 || c.replies[key] != nil {
		m.chatToast("error", i18n.Peek("botchat.queueEditBusy"))
		return
	}
	c.editing = item.ID
	v.cancelQueued(item, func() {
		c.editing = ""
		draft := m.draft(key)
		text := item.Text
		if typed := draft.Peek(); strings.TrimSpace(typed) != "" {
			text += "\n" + typed
		}
		draft.Set(text)
		for _, f := range item.Files {
			c.fileSeq++
			done := make(chan struct{})
			close(done)
			c.files[key] = append(c.files[key], &chatFile{ID: c.fileSeq, Name: f.Name, Path: f.Path, Kind: f.Kind, Bytes: f.Bytes, done: done})
		}
		if item.Quote != nil && c.replies[key] != nil {
			m.chatToast("error", i18n.Peek("botchat.queueEditReplyKept"))
		} else if item.Quote != nil {
			q := *item.Quote
			c.replies[key] = &q
		}
		c.focusKey = key
		c.bump()
	})
}

func (v *chatScreen) queueTray() {
	app, m := v.app, v.m
	ui.Dynamic(func() {
		th := m.Thread.Get()
		var here []GroupQueued
		elsewhere := 0
		stale := false
		for _, q := range th.Queue {
			if q.Thread == v.thread {
				here = append(here, q)
				stale = stale || q.State != ""
			} else {
				elsewhere++
			}
		}
		if len(here) == 0 && elsewhere == 0 {
			return
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(6, 0), s.BorderWidth(0, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			for _, item := range here {
				ui.Row().Key(v.key("queued:"+item.ID)).Style(s.Width(s.Fill), s.MinHeight(28), s.Padding(0, 14, 0, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
					color := chatSub(app)
					if item.State != "" {
						color = func() s.Color { return app.Palette.Get().Warning }
					}
					mark := chatMark(app, chatClockSVG, 14, color)
					if item.State == "" {
						mark.Tooltip(chatT("botchat.queued"))
					} else {
						chatText(app, kit.Type(app).Meta, color, chatT("bots.queueStale"), s.NoShrink(true))
					}
					chatText(app, kit.Type(app).Body, chatMute(app), kit.Fixed(strings.Join(strings.Fields(item.Text), " ")), s.SingleLine(true), s.Grow(1), s.MinWidth(0))
					kit.IconButton(app, kit.IconButtonProps{Key: v.key("queue-edit:" + item.ID), Icon: "pencil", Size: 24, IconSize: 14, Label: chatT("botchat.queueEdit"), OnClick: func() { v.editQueued(item) }})
					kit.IconButton(app, kit.IconButtonProps{Key: v.key("queue-remove:" + item.ID), Icon: "close", Size: 24, IconSize: 14, Label: chatT("botchat.queueRemove"), OnClick: func() { v.cancelQueued(item, nil) }})
				})
			}
			if stale {
				chatHint(app, chatT("botchat.queueStaleWhy"), s.Padding(4, 12))
			}
			if elsewhere > 0 {
				key := "botchat.queueInThreads"
				if v.thread != "" {
					key = "botchat.queueOutside"
				}
				if elsewhere == 1 {
					key += "One"
				}
				chatHint(app, func() string { return chatFill(i18n.T(key), "count", itoa(elsewhere)) }, s.Padding(4, 12))
			}
		})
	})
}
