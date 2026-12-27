package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func chatName(id string) string {
	if id == "weixin" {
		return i18n.T("connectors.weixinName")
	}
	return i18n.T("connectors.larkName")
}

func chatDescription(id string) string {
	if id == "weixin" {
		return i18n.T("connectors.weixinDescription")
	}
	return i18n.T("connectors.larkDescription")
}

func chatIcon(id string) string {
	if id == "weixin" {
		return "brand-wechat"
	}
	return "brand-lark"
}

func chatCommand(id string) string {
	return i18n.T("connectors.chatCommand." + id)
}

func chatSignInCommand(id string) string {
	if id == "lark" {
		return "lark-cli config init"
	}
	return chatCommand(id)
}

func chatCard(app *state.App, m *model, id string, flash bool, example func()) ui.Element {
	v := m.Chats.Peek()
	row := chatRow(v.Rows, id)
	name := chatName(id)
	if row == nil {
		return ui.Column().Style(s.Width(s.Fill)).Children(func() {
			if !v.Loaded || v.Err != "" {
				pending(app, v.Err, "chat-retry:"+id, m.loadChats)
			}
		})
	}
	busy := v.BusyID != ""
	el := card(app, flash, func() {
		cardHead(app, chatIcon(id), name, chatDescription(id), func() {
			if !row.Connected {
				return
			}
			kit.MoreMenu(app, "chat-more:"+id, func() string {
				return fill("connectors.moreFor", "name", name)
			}, func() []kit.MenuAction {
				return []kit.MenuAction{
					{Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: m.Chats.Peek().BusyID != "", Run: func() {
						m.updateChats(func(c *chatView) { c.DisconnectID = id })
					}},
				}
			})
		})
		if !row.Connected {
			example()
			if row.Connectable {
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(12), s.GapY(8), s.Align(s.Center)).Children(func() {
					label := func() string {
						if v.BusyID == id {
							return i18n.T("connectors.chatConnecting")
						}
						return fill("connectors.chatSetUp", "name", name)
					}
					kit.Button(app, kit.ButtonProps{Key: "chat-connect:" + id, Label: label, Tone: kit.Primary, Disabled: func() bool { return busy }, OnClick: func() { m.chatConnect(id) }})
					kit.Note(app, i18n.T("connectors.chatWho"))
				})
			}
			if v.Notice != "" || !row.Connectable {
				command := v.Notice
				if command == "" {
					command = chatCommand(id)
				}
				kit.Note(app, fill("connectors.chatRunInTerminal", "command", command))
			}
		} else {
			chatFacts(app, m, v, row, busy)
		}
		if v.DisconnectID == id {
			confirmBlock(app, "chat-disconnect-confirm:"+id,
				fill("connectors.chatDisconnectBody", "name", name, "command", chatCommand(id)),
				i18n.T("connectors.disconnect"), busy,
				func() { m.chatDisconnect(id) },
				func() { m.updateChats(func(c *chatView) { c.DisconnectID = "" }) })
		}
	})
	if row.Connected {
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(8), s.GapY(4), s.Align(s.Center)).Children(func() {
			icons.Icon("robot").Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			kit.Note(app, i18n.T("connectors.tipBots"))
			kit.Link(app, "chat-tip-bots:"+id, func() string { return i18n.T("connectors.tipBotsGo") }, func() {
				app.Page.Set("bots")
			})
		})
	}
	return el
}

func chatFacts(app *state.App, m *model, v chatView, row *chatStatus, busy bool) {
	sz := kit.Type(app)
	id := row.ID
	muted := func() s.Color { return app.Palette.Get().Muted }
	kit.Facts(func() {
		if stateKey, fixKey, down := chatHealth(row); stateKey != "" {
			receiving := row.Health.State == "receiving"
			kit.Fact(app, i18n.T("connectors.chatStatus"), func() {
				kit.Body(app, i18n.T(stateKey)).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color {
					p := app.Palette.Get()
					switch {
					case down:
						return p.Warning
					case receiving:
						return p.Success
					}
					return p.Muted
				}))
				if fixKey != "" {
					kit.WarningLine(app, fill(fixKey, "app", i18n.T("connectors.chat.app."+id), "command", chatSignInCommand(id)))
				}
			})
		}
		if row.Account != "" {
			kit.Fact(app, i18n.T("connectors.chatBot"), func() {
				account := ui.Text(row.Account).Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				if len(row.Since) >= 10 {
					since := fill("connectors.chatSince", "date", row.Since[:10])
					account.Tooltip(func() string { return since })
				}
			})
		}
		kit.Fact(app, i18n.T("connectors.chatAnswers"), func() {
			chatBotPicker(app, m, row, busy)
			if row.BotTaskID != "" {
				kit.Link(app, "chat-open-agent:"+id, func() string { return i18n.T("connectors.chatOpen") }, func() {
					app.Select(row.BotTaskID)
				})
			} else {
				kit.WarningLine(app, i18n.T("connectors.chatNoBotNote"))
			}
		})
		kit.Fact(app, i18n.T("connectors.chatAllowed"), func() {
			owner := i18n.T("connectors.chatYou")
			if row.Owner != "" {
				owner = fill("connectors.chatYouNamed", "name", row.Owner)
			}
			kit.Body(app, owner).Style(s.FontSize(sz.Meta))
			for _, allow := range row.Allow {
				ui.Row().Style(s.Gap(4), s.Align(s.Center), s.MinWidth(0)).Children(func() {
					ui.Text(allow).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.MaxWidth(160), s.TextColor(muted)).
						Tooltip(func() string { return allow })
					kit.IconButton(app, kit.IconButtonProps{
						Key: "chat-allow-remove:" + id + ":" + allow, Icon: "close", Size: 20, IconSize: 12,
						Label:    func() string { return fill("connectors.chatRemove", "id", allow) },
						Disabled: func() bool { return busy },
						OnClick:  func() { m.chatRemoveAllow(id, allow) },
					})
				})
			}
			if m.ChatEditing.Get() == "allow:"+id {
				chatInline(app, m, "chat-allow-input:"+id, "connectors.chatAllowAdd", m.ChatAllowDraft, func() {
					m.chatAddAllow(id, m.ChatAllowDraft.Peek())
				})
				return
			}
			kit.LinkOff(app, "chat-allow-add:"+id, func() string { return i18n.T("connectors.add") }, func() bool { return busy }, func() {
				m.ChatAllowDraft.Set("")
				m.ChatEditing.Set("allow:" + id)
			})
		})
		if row.Tone == nil {
			return
		}
		tone := *row.Tone
		kit.Fact(app, i18n.T("connectors.chatTone"), func() {
			if m.ChatEditing.Get() == "tone:"+id {
				chatInline(app, m, "chat-tone-input:"+id, "connectors.chatTone", m.ChatToneDraft, func() {
					m.chatSetTone(id, m.ChatToneDraft.Peek())
				})
				return
			}
			kit.Body(app, tone).Style(s.FontSize(sz.Meta), s.MinWidth(0))
			kit.LinkOff(app, "chat-tone-edit:"+id, func() string { return i18n.T("connectors.chatEdit") }, func() bool { return busy }, func() {
				m.ChatToneDraft.Set(tone)
				m.ChatEditing.Set("tone:" + id)
			})
		})
	})
}

func chatInline(app *state.App, m *model, key, labelKey string, draft *ui.Signal[string], save func()) {
	input := ui.TextInput(draft)
	if labelKey == "connectors.chatAllowAdd" {
		input.Placeholder(func() string { return i18n.T(labelKey) })
	}
	input.Label(func() string { return i18n.T(labelKey) }).Key(key).AutoFocus()
	input.OnSubmit(save)
	input.OnKey(func(ev ui.KeyEvent) bool {
		if ev.Key != ui.KeyEscape {
			return false
		}
		m.closeChatEdit()
		return true
	})
	input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(120), s.FontSize(kit.Type(app).Meta), s.Font(theme.SansFont)))
}

func chatBotPicker(app *state.App, m *model, row *chatStatus, busy bool) {
	bots := m.chatBots()
	found := false
	for _, bot := range bots {
		if bot.ID == row.BotTaskID {
			found = true
			break
		}
	}
	if row.BotTaskID != "" && !found {
		name := row.BotName
		if name == "" {
			name = row.BotTaskID
		}
		bots = append(bots, botChoice{ID: row.BotTaskID, Name: name})
	}
	ids := []string{""}
	for _, bot := range bots {
		ids = append(ids, bot.ID)
	}
	sel := ui.SelectNamed(m.ChatBotPick, ids, func(value string) string {
		if value == "" {
			return i18n.T("connectors.chatNoBot")
		}
		for _, bot := range bots {
			if bot.ID == value {
				return bot.Name
			}
		}
		return value
	})
	sel.Key("chat-bot:" + row.ID).Label(func() string { return i18n.T("connectors.chatAnswers") }).Style(kit.Select(app))
	sel.Disabled(func() bool { return busy })
}

func chatHandDialog(app *state.App, m *model) {
	text := func(release, take string, pairs func(c chatBotConfirm) []string) func() string {
		return func() string {
			c := m.BotConfirm.Get()
			if c == nil {
				return ""
			}
			key := take
			if c.Release {
				key = release
			}
			return fill(key, pairs(*c)...)
		}
	}
	names := func(c chatBotConfirm) []string {
		return []string{"name", c.ChatName, "from", c.FromName, "to", c.ToName}
	}
	kit.Confirm(app, kit.ConfirmProps{
		Key:    "chat-hand",
		Open:   m.HandOpen,
		Title:  text("connectors.handReleaseTitle", "connectors.handTakeTitle", names),
		Body:   text("connectors.handReleaseBody", "connectors.handTakeBody", names),
		Action: text("connectors.handReleaseOk", "connectors.handTakeOk", names),
		Busy:   m.HandBusy.Get,
		Error:  m.HandError.Get,
		OnConfirm: func() {
			if c := m.BotConfirm.Peek(); c != nil {
				m.chatHand(*c, true)
			}
		},
	})
}
