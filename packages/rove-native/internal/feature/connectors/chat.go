package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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

func chatCard(app *state.App, m *model, id string, flash bool, example func()) ui.Element {
	v := m.Chats.Peek()
	row := chatRow(v.Rows, id)
	name := chatName(id)
	return card(app, flash, func() {
		cardHead(app, chatIcon(id), chatName(id), chatDescription(id), func() {
			if row == nil || !row.Connected {
				return
			}
			kit.MoreMenu(app, "chat-more:"+id, func() string {
				return fill("connectors.moreFor", "name", name)
			}, func() []kit.MenuAction {
				cur := m.Chats.Peek()
				return []kit.MenuAction{
					{Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: cur.BusyID != "", Run: func() {
						m.updateChats(func(c *chatView) { c.DisconnectID = id; c.Error = "" })
					}},
				}
			})
		})
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, v.Err)
				kit.Button(app, kit.ButtonProps{Key: "chat-retry:" + id, Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadChats})
			})
		}
		if !v.Loaded && v.Err == "" {
			kit.Note(app, i18n.T("connectors.loading"))
		}
		if v.Loaded && row == nil {
			kit.Note(app, i18n.T("connectors.noData"))
			return
		}
		if row == nil {
			return
		}
		busy := v.BusyID != ""
		if !row.Connected {
			example()
			command := v.Notice
			if command == "" {
				command = chatCommand(id)
			}
			if v.Notice != "" || !row.Connectable {
				kit.Note(app, fill("connectors.chatRunInTerminal", "command", command))
			}
			if row.Connectable {
				disabled := func() bool { return busy }
				label := func() string {
					if v.BusyID == id {
						return i18n.T("connectors.chatConnecting")
					}
					return fill("connectors.chatSetUp", "name", name)
				}
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
					kit.Button(app, kit.ButtonProps{Key: "chat-connect:" + id, Label: label, Tone: kit.Primary, Disabled: disabled, OnClick: func() { m.chatConnect(id) }})
				})
				kit.Note(app, i18n.T("connectors.chatWho"))
			}
			if v.Error != "" {
				kit.ErrorLine(app, fill("connectors.chatConnectFailed", "message", v.Error))
			}
			return
		}
		if stateKey, fixKey, down := chatHealth(row); stateKey != "" {
			stateText := i18n.T(stateKey)
			tone := "muted"
			if down {
				tone = "warning"
			} else if row.Health != nil && row.Health.State == "receiving" {
				tone = "success"
			}
			ui.Row().Style(s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
				kit.Pill(app, stateText, tone)
				if fixKey != "" {
					kit.WarningLine(app, fill(fixKey, "app", name, "command", chatCommand(id)))
				}
			})
		}
		if row.Account != "" {
			since := ""
			if row.Since != "" {
				date := row.Since
				if len(date) >= 10 {
					date = date[:10]
				}
				since = fill("connectors.chatSince", "date", date)
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				keyValue(app, i18n.T("connectors.chatBot"), row.Account, false)
				if since != "" {
					kit.Fine(app, since)
				}
			})
		}
		chatBotsRow(app, m, v, row, name, busy)
		if confirm := m.BotConfirm.Peek(); confirm != nil && confirm.ChatID == id {
			chatBotConfirmBlock(app, m, v, confirm)
		}
		chatAllowRow(app, m, v, row, busy)
		if row.Tone != nil {
			chatToneRow(app, m, v, row, id, busy)
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
		if v.Notice != "" {
			kit.SuccessLine(app, v.Notice)
		}
		if v.DisconnectID == id {
			confirmBlock(app, "chat-disconnect-confirm:"+id,
				fill("connectors.chatDisconnectBody", "name", name, "command", chatCommand(id)),
				i18n.T("connectors.disconnect"), busy,
				func() { m.chatDisconnect(id) },
				func() { m.updateChats(func(c *chatView) { c.DisconnectID = "" }) })
		}
		ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
			kit.Note(app, i18n.T("connectors.tipBots"))
			kit.LinkOff(app, "chat-tip-bots:"+id, func() string { return i18n.T("connectors.tipBotsGo") }, nil, func() {
				app.Page.Set("bots")
			})
		})
	})
}

func chatBotsRow(app *state.App, m *model, v chatView, row *chatStatus, name string, busy bool) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(i18n.T("connectors.chatAnswers")).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if row.BotTaskID != "" {
				kit.LinkOff(app, "chat-open-agent:"+row.ID, func() string { return i18n.T("connectors.chatOpen") }, nil, func() {
					app.Select(row.BotTaskID)
				})
			}
		})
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
		ids := make([]string, 0, len(bots)+1)
		ids = append(ids, "")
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
		if row.BotTaskID == "" {
			kit.WarningLine(app, i18n.T("connectors.chatNoBotNote"))
		}
	})
}

func chatBotConfirmBlock(app *state.App, m *model, v chatView, c *chatBotConfirm) {
	busy := v.BusyID != ""
	title := fill("connectors.chatTakeTitle", "name", c.ChatName, "to", c.ToName)
	body := fill("connectors.chatTakeBody", "name", c.ChatName, "from", c.FromName, "to", c.ToName)
	action := fill("connectors.chatTakeOk", "to", c.ToName)
	if c.Release {
		title = fill("connectors.chatReleaseTitle", "name", c.ChatName)
		body = fill("connectors.chatReleaseBody", "name", c.ChatName, "from", c.FromName)
		action = i18n.T("connectors.chatReleaseOk")
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Text(title).Style(
			s.FontSize(kit.Type(app).Body), s.FontWeight(s.Semibold), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		confirmBlock(app, "chat-bot-confirm:"+c.ChatID, body, action, busy,
			func() { m.chatMove(c.ChatID, c.ToTask, c.ToName, c.ChatName, c.Release) },
			func() { m.BotConfirm.Set(nil); m.syncChatPick() })
	})
}

func chatAllowRow(app *state.App, m *model, v chatView, row *chatStatus, busy bool) {
	sz := kit.Type(app)
	editing := m.ChatEditing.Get() == "allow:"+row.ID
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(i18n.T("connectors.chatAllowed")).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			owner := i18n.T("connectors.chatYou")
			if row.Owner != "" {
				owner = fill("connectors.chatYouNamed", "name", row.Owner)
			}
			kit.Body(app, owner)
			for _, allow := range row.Allow {
				id := allow
				ui.Row().Style(s.Gap(2), s.Align(s.Center), s.Padding(2, 6), s.Radius(999),
					s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
					ui.Text(id).Style(
						s.FontSize(sz.Meta), s.SingleLine(true), s.MaxWidth(180),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					kit.LinkOff(app, "chat-allow-remove:"+row.ID+":"+id,
						func() string { return "×" }, func() bool { return busy },
						func() { m.chatRemoveAllow(row.ID, id) }).
						Label(func() string { return fill("connectors.chatRemove", "id", id) })
				})
			}
			if !editing {
				kit.LinkOff(app, "chat-allow-add:"+row.ID,
					func() string { return i18n.T("connectors.add") }, func() bool { return busy },
					func() {
						m.ChatAllowDraft.Set("")
						m.ChatEditing.Set("allow:" + row.ID)
					})
			}
		})
		if editing {
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				input := ui.TextInput(m.ChatAllowDraft)
				input.Placeholder(func() string { return i18n.T("connectors.chatAllowAdd") })
				input.Label(func() string { return i18n.T("connectors.chatAllowAdd") })
				input.Key("chat-allow-input:" + row.ID)
				input.OnSubmit(func() { m.chatAddAllow(row.ID, m.ChatAllowDraft.Peek()) })
				input.Style(s.Of(inputWidth(app), s.Grow(1)))
				kit.Button(app, kit.ButtonProps{Key: "chat-allow-save:" + row.ID, Label: func() string { return i18n.T("connectors.add") }, Disabled: func() bool { return busy }, OnClick: func() { m.chatAddAllow(row.ID, m.ChatAllowDraft.Peek()) }})
				kit.Button(app, kit.ButtonProps{Key: "chat-allow-cancel:" + row.ID, Label: func() string { return i18n.T("connectors.cancel") }, OnClick: func() { m.ChatEditing.Set(""); m.ChatAllowDraft.Set("") }})
			})
		}
	})
}

func chatToneRow(app *state.App, m *model, v chatView, row *chatStatus, id string, busy bool) {
	sz := kit.Type(app)
	editing := m.ChatEditing.Get() == "tone:"+id
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(i18n.T("connectors.chatTone")).Style(
			s.FontSize(sz.Meta), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if editing {
			input := ui.TextInput(m.ChatToneDraft)
			input.Label(func() string { return i18n.T("connectors.chatTone") })
			input.Key("chat-tone-input:" + id)
			input.OnSubmit(func() { m.chatSetTone(id, m.ChatToneDraft.Peek()) })
			input.Style(inputWidth(app))
			kit.Button(app, kit.ButtonProps{Key: "chat-tone-save:" + id, Label: func() string { return i18n.T("connectors.save") }, Disabled: func() bool { return busy }, OnClick: func() { m.chatSetTone(id, m.ChatToneDraft.Peek()) }})
			kit.Button(app, kit.ButtonProps{Key: "chat-tone-cancel:" + id, Label: func() string { return i18n.T("connectors.cancel") }, OnClick: func() { m.ChatEditing.Set("") }})
			return
		}
		tone := ""
		if row.Tone != nil {
			tone = *row.Tone
		}
		kit.Body(app, tone)
		kit.LinkOff(app, "chat-tone-edit:"+id, func() string { return i18n.T("connectors.edit") },
			func() bool { return busy }, func() {
				m.ChatToneDraft.Set(tone)
				m.ChatEditing.Set("tone:" + id)
			})
	})
}

func inputWidth(app *state.App) s.Attr {
	return s.Of(s.Width(220), s.FontSize(kit.Type(app).Body), s.Font(theme.SansFont))
}
