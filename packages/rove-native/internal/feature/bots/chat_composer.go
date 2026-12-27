package bots

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

const (
	chatMessageLimit = 12000
	chatQueueLimit   = 5
)

func chatQueueBusy(th GroupThread) bool {
	return groupBusy(th.Turn) || slices.ContainsFunc(th.Queue, func(q GroupQueued) bool { return q.State == "" })
}

func (v *chatScreen) problem() string {
	m := v.m
	c := chatOf(m)
	th := m.Thread.Get()
	key := v.draftKey()
	switch {
	case utf8.RuneCountInString(strings.TrimSpace(m.draft(key).Get())) > chatMessageLimit:
		return chatFill(i18n.T("bots.tooLong"), "limit", itoa(chatMessageLimit))
	case len(c.files[key]) > chatMaxFiles:
		return chatFill(i18n.T("bots.tooManyFiles"), "limit", itoa(chatMaxFiles))
	case len(th.Queue) >= chatQueueLimit && chatQueueBusy(th):
		return i18n.T("bots.queueFull")
	}
	return c.failed[key]
}

func (v *chatScreen) ready() bool {
	m := v.m
	c := chatOf(m)
	c.track()
	key := v.draftKey()
	text := strings.TrimSpace(m.draft(key).Get())
	if text == "" || c.sending[key] || c.files[key] != nil && len(c.files[key]) > chatMaxFiles || utf8.RuneCountInString(text) > chatMessageLimit {
		return false
	}
	if i := strings.LastIndex(text, "@"); i >= 0 && i == len(text)-1 && (i == 0 || text[i-1] == ' ' || text[i-1] == '\n' || text[i-1] == '\t') {
		return false
	}
	th := m.Thread.Get()
	return !(len(th.Queue) >= chatQueueLimit && chatQueueBusy(th))
}

func chatMembersKey(list []GroupMember) string {
	ids := make([]string, len(list))
	for i, m := range list {
		ids[i] = m.TaskID
	}
	slices.Sort(ids)
	return strings.Join(ids, ",")
}

func (v *chatScreen) submit() {
	m := v.m
	c := chatOf(m)
	if !v.ready() {
		return
	}
	id, key := v.id, v.draftKey()
	th := m.Thread.Peek()
	draft := m.draft(key)
	text := strings.TrimSpace(draft.Peek())
	group := th.Group
	if group.ID != id {
		return
	}
	delete(c.failed, key)
	c.sending[key] = true
	c.bump()
	reply := c.replies[key]
	files := slices.Clone(c.files[key])
	once := m.onceToken(key, text)
	stale := c.stale(id)
	go func() {
		for _, f := range files {
			<-f.done
		}
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		now := group
		var err error
		if stale {
			var fresh GroupThread
			err = m.do(ctx, "bots.groupRead", map[string]any{"id": id}, &fresh)
			now = fresh.Group
		}
		changed := err == nil && chatMembersKey(now.Members) != chatMembersKey(group.Members)
		if err == nil && !changed {
			args := map[string]any{"id": id, "updated": now.Updated, "text": text, "queue": true, "once": once}
			if reply != nil {
				args["replyTo"] = reply.Ref
			}
			var list []map[string]any
			for _, f := range files {
				if f.Path != "" {
					list = append(list, map[string]any{"path": f.Path, "name": f.Name})
				}
			}
			if len(list) > 0 {
				args["files"] = list
			}
			if v.thread != "" {
				args["thread"] = v.thread
			}
			err = m.do(ctx, "bots.groupSend", args, nil)
		}
		m.post(func() {
			delete(c.sending, key)
			switch {
			case changed:
				c.failed[key] = i18n.Peek("botchat.groupMembersChanged")
			case err != nil:
				why := kit.ErrorText(err)
				switch {
				case strings.Contains(why, "Unknown group"):
					c.failed[key] = i18n.Peek("botchat.groupGone")
				case strings.Contains(why, "not found"):
					c.failed[key] = i18n.Peek("botchat.quoteMissing")
				default:
					c.failed[key] = i18n.Peek("botchat.groupSendError")
				}
			default:
				m.clearOnce(key, text)
				if strings.TrimSpace(draft.Peek()) == text {
					draft.Set("")
				}
				c.files[key] = slices.DeleteFunc(c.files[key], func(f *chatFile) bool { return slices.Contains(files, f) })
				if len(c.files[key]) == 0 {
					delete(c.files, key)
				}
				if c.replies[key] == reply {
					delete(c.replies, key)
				}
				v.toLatest()
			}
			c.bump()
			m.loadGroup(id, false)
			if v.thread != "" {
				m.loadThreads(id)
				botsideThreadLoad(v.app, m, id, v.thread)
			}
		})
	}()
}

func (v *chatScreen) composer() {
	app, m := v.app, v.m
	c := chatOf(m)
	key := v.draftKey()
	draft := m.draft(key)
	var ta *ui.TextAreaElement
	ui.Column().Style(s.Width(s.Fill)).OnFileDragOver(func(over bool) {
		want := ""
		if over {
			want = key
		}
		if over && c.dragOver != key || !over && c.dragOver == key {
			c.dragOver = want
			c.bump()
		}
	}).OnFileDrop(func(paths []string) {
		c.dragOver = ""
		m.chatAttachPaths(key, paths)
		c.bump()
	}).Children(func() {
		ui.Dynamic(func() {
			c.track()
			if text := v.problem(); text != "" {
				chatErrorLine(app, kit.Fixed(text)).Style(s.Padding(0, 12, 4, 12))
			}
			if scope := chatFileScope(c.files[key]); scope != "" {
				chatText(app, kit.Type(app).Meta, chatMute(app), kit.Fixed(scope), s.Wrap(true), s.Padding(0, 12, 4, 12))
			}
			v.replyPreview()
		})
		card := ui.Column().Style(
			s.Width(s.Fill), s.Radius(16), s.BorderWidth(1), s.Overflow(s.Clip),
			s.BorderColor(func() s.Color {
				c.track()
				if c.dragOver == key {
					return app.Palette.Get().Accent
				}
				return app.Palette.Get().Line
			}),
			s.FocusWithin(s.BorderColor(s.Palette.BorderStrong)),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
		)
		card.Children(func() {
			v.queueTray()
			v.attachments()
			ta = ui.TextArea(draft)
			ta.Lines(1, 8).
				Placeholder(v.prompt()).
				ReadOnly(func() bool { c.track(); return c.sending[key] }).
				OnTextKey(func(k ui.TextKey) bool { return v.composerKey(ta, k) }).
				OnPaste(func(string) bool { return false }).
				Style(
					s.Width(s.Fill), s.Padding(11, 16, 4, 16), s.BorderWidth(0), s.Background(s.Transparent),
					s.FontSize(kit.Type(app).Display), s.LineHeight(1.375), s.TextColor(chatInk(app)),
					s.PlaceholderColor(chatMute(app)),
				).
				Key(v.key("input")).
				Label(v.prompt())
			ta.OnChange(func() {
				c.menuKey, c.menuOff, c.menuAt = key, "", 0
				delete(c.failed, key)
				c.bump()
			})
			v.composerBar(ta)
		})
		ui.Watch(func() string { c.track(); return c.focusKey }, func(k, _ string) {
			if k == key && ta.Valid() {
				ta.Focus()
				c.focusKey = ""
			}
		})
		ui.Show(func() bool { return v.menu(ta).open }, func() {
			ui.AttachTo(card, ui.Placement{Side: ui.SideTop, Offset: 4}, func(panel ui.Element) {
				panel.Style(
					s.Width(360), s.Padding(4), s.Radius(12), s.BorderWidth(1),
					s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
				)
				ui.Dynamic(func() {
					if menu := v.menu(ta); menu.open {
						v.mentionMenu(ta, menu)
					}
				})
			})
		})
	})
}

func (v *chatScreen) composerKey(ta *ui.TextAreaElement, k ui.TextKey) bool {
	m := v.m
	c := chatOf(m)
	if ta == nil || !ta.Valid() || ta.Composing() {
		return false
	}
	if menu := v.menu(ta); menu.open && k.Mods == 0 {
		n := len(menu.choices)
		cur := min(c.menuAt, n-1)
		switch k.Key {
		case ui.KeyDown:
			c.menuAt = (cur + 1) % n
		case ui.KeyUp:
			c.menuAt = (cur + n - 1) % n
		case ui.KeyEnter, ui.KeyTab:
			v.accept(ta, menu.at, menu.choices[cur])
		case ui.KeyEscape:
			c.menuOff = v.draftKey() + ":" + itoa(menu.at)
		default:
			return false
		}
		c.bump()
		return true
	}
	switch {
	case k.Key == ui.KeyEscape && k.Mods == 0 && c.replies[v.draftKey()] != nil:
		delete(c.replies, v.draftKey())
		c.bump()
		return true
	case k.Key == ui.KeyV && k.Mods == ui.Cmd:
		return m.chatPaste(v.draftKey())
	case k.Key == ui.KeyEnter && k.Mods == ui.Shift:
		start, end := ta.TextSelection()
		ta.ReplaceText(start, end, "\n")
		return true
	case k.Key == ui.KeyEnter && k.Mods == 0:
		v.submit()
		return true
	}
	return false
}

func (v *chatScreen) composerBar(ta *ui.TextAreaElement) {
	app, m := v.app, v.m
	c := chatOf(m)
	key := v.draftKey()
	ui.Row().Style(s.Width(s.Fill), s.Padding(2, 8, 8, 8), s.Gap(4), s.Align(s.Center)).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("attach"), Icon: "paperclip", Size: 32, Label: chatT("bots.attach"),
			Disabled: func() bool { c.track(); return c.sending[key] },
			OnClick:  func() { m.chatPickFiles(key) }})
		kit.IconButton(app, kit.IconButtonProps{Key: v.key("mention"), Icon: "at", Size: 32, Label: chatT("botchat.mention"), OnClick: func() {
			if !ta.Valid() {
				return
			}
			_, end := ta.TextSelection()
			before := []rune(m.draft(key).Peek())
			before = before[:min(end, len(before))]
			token := "@"
			if len(before) > 0 && before[len(before)-1] != ' ' && before[len(before)-1] != '\n' {
				token = " @"
			}
			c.menuKey, c.menuOff, c.menuAt = key, "", 0
			ta.ReplaceText(end, end, token)
			ta.Focus()
			c.bump()
		}})
		ui.Show(func() bool {
			th := m.Thread.Get()
			return !groupBusy(th.Turn) && slices.ContainsFunc(th.Queue, func(q GroupQueued) bool { return q.State == "" })
		}, func() {
			kit.Link(app, v.key("resume"), chatT("botchat.queueResume"), func() {
				v.send("resume:"+v.id, "bots.groupResume", map[string]any{"id": v.id}, func(error) { m.loadGroup(v.id, false) })
			})
		})
		ui.Box().Style(s.Grow(1))
		hovered := ui.NewSignal(false)
		label := func() string {
			if chatQueueBusy(m.Thread.Get()) {
				return i18n.T("botchat.queueSend")
			}
			return i18n.T("botchat.send")
		}
		sending := func() bool { c.track(); return c.sending[key] }
		ui.Box().Key(v.key("send")).Style(
			s.Width(32), s.Height(32), s.Radius(16), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				switch {
				case v.ready() && hovered.Get():
					return p.AccentHover
				case v.ready() || sending():
					return p.Accent
				}
				return p.Inset
			}),
		).Role(ui.RoleButton).Label(label).Tooltip(label).Focusable().Disabled(func() bool { return !v.ready() }).
			OnHover(hovered.Set).OnClick(v.submit).Children(func() {
			ui.Dynamic(func() {
				if sending() {
					ui.Spinner().Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
					return
				}
				chatMark(app, chatArrowUp, 16, func() s.Color {
					if v.ready() {
						return app.Palette.Get().Paper
					}
					return app.Palette.Get().Subtle
				})
			})
		})
	})
}

func (v *chatScreen) prompt() func() string {
	if v.thread != "" {
		return func() string { return i18n.T("bots.threadPrompt") }
	}
	return chatT("botchat.groupPrompt")
}
