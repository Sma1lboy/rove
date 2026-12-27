package bots

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "bots",
		Title: func() string { return i18n.Peek("bots.pageTitle") },
		Icon:  "robot",
		View:  View,
	})
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if !m.Loaded.Peek() {
		go m.refresh()
	}
	go m.ensureEngines()
	if m.GroupID.Peek() != "" {
		m.StartGroupPoll(m.GroupID.Peek())
	}
	ui.Shortcut(0, ui.KeyEscape, func() {
		switch {
		case m.NewForm.Peek():
			m.CloseNewForm()
		case m.GroupFormOpen.Peek():
			m.CloseGroupForm()
		case m.GroupID.Peek() != "":
			m.CloseGroup()
		case m.Selected.Peek() != "":
			m.SelectBot("")
		}
	})
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill), s.Background(app.Palette.Get().Paper),
		).Children(func() {
			ui.Dynamic(func() {
				loaded := m.Loaded.Get()
				errText := m.LoadErr.Get()
				if !loaded {
					kit.Empty(app, kit.EmptyProps{Message: i18n.T("bots.loading"), Error: errText, Retry: func() { go m.refresh() }, Key: "bots-retry"})
					return
				}
				if m.NewForm.Get() {
					newBotView(app, m)
					return
				}
				if m.GroupFormOpen.Get() {
					groupFormView(app, m)
					return
				}
				if m.GroupID.Get() != "" {
					groupChatView(app, m, m.GroupID.Get())
					return
				}
				if m.Selected.Get() != "" {
					botDetailView(app, m, m.Selected.Get())
					return
				}
				directoryView(app, m)
			})
		})
	})
}

func pageHeader(app *state.App, title, note string, actions func()) {
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(title).Style(s.FontSize(16), s.FontWeight(s.Semibold), s.TextColor(app.Palette.Get().Ink))
			if note != "" {
				ui.Text(note).Style(
					s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle),
				)
			}
		})
		if actions != nil {
			actions()
		}
	})
}

func directoryView(app *state.App, m *Model) {
	pageHeader(app, i18n.T("bots.manager"), "", func() {
		ui.Dynamic(func() {
			_ = m.Payload.Get()
			_ = m.EditRev.Get()
			tab := m.Tab.Get()
			if tab == "groups" {
				can := countCanGroup(m.Payload.Peek()) >= 2
				kit.Button(app, kit.ButtonProps{Key: "bots-new-group", Label: kit.Fixed(i18n.T("bots.newGroup")), Tone: kit.Primary, Disabled: func() bool { return !can }, OnClick: func() {
					m.OpenGroupForm("")
				}})
				return
			}
			kit.Button(app, kit.ButtonProps{Key: "bots-new", Label: kit.Fixed(i18n.T("bots.fresh")), Tone: kit.Primary, OnClick: func() { m.OpenNewForm() }})
		})
	})
	ui.Dynamic(func() {
		_ = m.Payload.Get()
		_ = m.Tab.Get()
		_ = m.Query.Get()
		_ = m.LookRev.Get()
		_ = m.EditRev.Get()
		_ = m.GroupsLoaded.Get()
		_ = m.GroupsErr.Get()
		_ = m.GroupList.Get()
		_ = m.GroupDeleteConfirm.Get()
		_ = m.Busy.Get()
		pay := m.Payload.Peek()
		tab := m.Tab.Get()
		query := m.Query.Get()
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(12, 24, 8, 24), s.Gap(12), s.Align(s.Center),
		).Children(func() {
			dir := BotDirectory(pay, tab, query)
			tabButton(app, m, "visible", fmt.Sprintf("%s %d", i18n.T("bots.visible"), dir.CountV))
			tabButton(app, m, "hidden", fmt.Sprintf("%s %d", i18n.T("bots.hidden"), dir.CountH))
			tabButton(app, m, "groups", i18n.T("bots.groups"))
			ui.Box().Style(s.Grow(1))
			placeholder := i18n.T("bots.search")
			if tab == "groups" {
				placeholder = i18n.T("bots.searchGroups")
			}
			ui.Box().Style(s.Width(240)).Children(func() {
				textInput(app, m.Query, "bots-search", i18n.T("bots.search"), placeholder, nil)
			})
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(900), s.Padding(8, 24, 40, 24), s.Gap(4),
				).Children(func() {
					if tab == "groups" {
						groupsTab(app, m, pay, float64(time.Now().UnixMilli()))
						return
					}
					dir := BotDirectory(pay, tab, query)
					if len(dir.Visible) == 0 {
						msg := i18n.T("bots.noVisible")
						if tab == "hidden" {
							msg = i18n.T("bots.noHidden")
						}
						if dir.Term != "" {
							msg = i18n.T("bots.noMatch")
						}
						kit.Empty(app, kit.EmptyProps{Message: msg})
						return
					}
					now := float64(time.Now().UnixMilli())
					for _, task := range dir.Visible {
						botRow(app, m, task, tab == "hidden", now)
					}
				})
			})
		})
	})
}

func tabButton(app *state.App, m *Model, id, label string) {
	active := m.Tab.Peek() == id
	hovered := ui.NewSignal(false)
	ui.Box().Style(
		s.Height(30), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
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
	).Key("bots-tab:" + id).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(func() {
		m.Tab.Set(id)
		if id == "groups" {
			m.refreshGroups()
		}
	}).Children(func() {
		ui.Text(label).Style(
			s.FontSize(13),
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

func countCanGroup(p Payload) int {
	count := 0
	for _, t := range p.Tasks {
		if canGroup(t) {
			count++
		}
	}
	return count
}

func botRow(app *state.App, m *Model, task Task, archived bool, now float64) {
	asks := 0
	if !archived {
		asks = m.asksOf(task)
	}
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(64), s.Padding(8, 10), s.Gap(12), s.Radius(10), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key("bots-row:" + task.ID).Role(ui.RoleButton).Label(task.Name()).
		OnHover(hovered.Set).OnClick(func() {
		if archived {
			return
		}
		m.SelectBot(task.ID)
	}).Children(func() {
		ui.Box().Style(s.Width(48), s.Height(48)).Children(func() {
			botAvatar(app, m, task, 48, false)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(task.Name()).Style(
					s.FontSize(14), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(app.Palette.Get().Ink),
				)
				if !archived {
					state := botStateLabel(task, asks)
					if state != "" {
						line := botLine(task, asks)
						tone := app.Palette.Get().Muted
						if line.Kind == "waiting" || line.Trouble != "" {
							tone = app.Palette.Get().Warning
						} else if line.Kind == "working" {
							tone = app.Palette.Get().Info
						} else if line.Kind == "said" {
							tone = app.Palette.Get().Muted
						}
						ui.Text(state).Style(
							s.FontSize(12), s.Grow(1), s.SingleLine(true),
							s.TextColor(tone),
						)
					}
				}
			})
			ui.Text(botDetails(task)).Style(
				s.FontSize(12), s.SingleLine(true),
				s.TextColor(app.Palette.Get().Subtle),
			)
		})
		if archived {
			kit.Button(app, kit.ButtonProps{Key: "bots-unarchive:" + task.ID, Label: kit.Fixed(i18n.T("bots.show")), Disabled: func() bool {
				return m.BusyPeek("unarchive:" + task.ID)
			}, OnClick: func() { m.UnarchiveBot(task.ID) }})
		} else {
			icons.Icon("chevron-right").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Subtle))
		}
	})
}

func botDetailView(app *state.App, m *Model, id string) {
	if _, ok := m.botByID(id); !ok {
		kit.Empty(app, kit.EmptyProps{Message: i18n.T("bots.gone"), Retry: func() { m.SelectBot("") }, Key: "bots-retry"})
		return
	}
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(8), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: "bots-back", Icon: "chevron-left", Label: kit.Fixed(i18n.T("bots.back")), OnClick: func() { m.SelectBot("") }})
		ui.Text(func() string {
			_ = m.Payload.Get()
			if bot, ok := m.botByID(id); ok {
				return bot.Name()
			}
			return ""
		}).Style(
			s.FontSize(14), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
			s.TextColor(app.Palette.Get().Ink),
		)
		kit.Button(app, kit.ButtonProps{Key: "bots-chat-open", Label: kit.Fixed(i18n.T("bots.openChat")), Tone: kit.Primary, OnClick: func() { m.app.Select(id) }})
	})
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(820), s.Padding(18, 24, 40, 24), s.Gap(10),
			).Children(func() {
				ui.Dynamic(func() {
					_ = m.Payload.Get()
					_ = m.LookRev.Get()
					_ = m.EditRev.Get()
					_ = m.Busy.Get()
					_ = m.RenameOpen.Get()
					_ = m.LookOpen.Get()
					_ = m.FilesOpen.Get()
					_ = m.SessionsOpen.Get()
					_ = m.DeleteOpen.Get()
					_ = m.NewConvOpen.Get()
					_ = m.NewConvEngine.Get()
					_ = m.NewConvErr.Get()
					_ = m.FileEdit.Get()
					_ = m.FileErr.Get()
					_ = m.RenameErr.Get()
					_ = m.Engines.Get()
					cur, exists := m.botByID(id)
					if !exists {
						return
					}
					curAsks := m.asksOf(cur)
					detailHero(app, m, cur, curAsks)
					if curAsks > 0 {
						ui.Row().Style(
							s.Width(s.Fill), s.Padding(8, 12), s.Gap(10), s.Align(s.Center), s.Radius(10),
							s.Background(app.Palette.Get().Inset), s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
						).Children(func() {
							ui.Text(fmt.Sprintf(i18n.T("bots.needsYouCount"), curAsks)).Style(
								s.FontSize(13), s.Grow(1), s.TextColor(app.Palette.Get().Ink),
							)
							kit.Link(app, "bots-go-inbox", kit.Fixed(i18n.T("bots.openInbox")), func() {
								m.app.InboxBot.Set(cur.ID)
								m.app.Page.Set("inbox")
							})
						})
					}
					renameCard(app, m, cur)
					lookCard(app, m, cur)
					deleteCard(app, m, cur)
					conversationsSection(app, m, cur)
					engineSection(app, m, cur)
					filesSection(app, m, cur)
					sessionsSection(app, m, cur)
				})
			})
		})
	})
}

func detailHero(app *state.App, m *Model, bot Task, asks int) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(16), s.Align(s.Center)).Children(func() {
		ui.Box().Style(s.Width(72), s.Height(72)).Children(func() {
			botAvatar(app, m, bot, 72, true)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(bot.Name()).Style(
				s.FontSize(20), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(app.Palette.Get().Ink),
			)
			line := botLine(bot, asks)
			state := botStateLabel(bot, asks)
			if state != "" {
				ui.Text(state).Style(s.FontSize(13), s.SingleLine(true), s.TextColor(app.Palette.Get().Muted))
			} else if line.Kind == "said" {
				ui.Text(line.Text).Style(
					s.FontSize(13), s.MaxLines(2), s.TextColor(app.Palette.Get().Muted),
				)
			}
			ui.Text(botDetails(bot)).Style(
				s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle),
			)
		})
	})
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
		kit.Button(app, kit.ButtonProps{Key: "bots-conv-new", Label: kit.Fixed(i18n.T("bots.newConversation")), OnClick: func() { m.OpenNewConv(bot) }})
		kit.Button(app, kit.ButtonProps{Key: "bots-rename", Label: kit.Fixed(i18n.T("bots.rename")), OnClick: func() { m.StartRename(bot) }})
		lookOpen := m.LookOpen.Peek()
		kit.Button(app, kit.ButtonProps{Key: "bots-look", Label: kit.Fixed(i18n.T("bots.faceEdit")), Tone: kit.PrimaryIf(lookOpen), OnClick: func() {
			m.LookOpen.Set(!lookOpen)
		}})
		filesOpen := m.FilesOpen.Peek()
		kit.Button(app, kit.ButtonProps{Key: "bots-files", Label: kit.Fixed(i18n.T("bots.files")), Tone: kit.PrimaryIf(filesOpen), OnClick: func() {
			open := !filesOpen
			m.FilesOpen.Set(open)
			if open {
				m.FileEdit.Set("")
				m.LoadFiles(bot.ID)
			}
		}})
		sessionsOpen := m.SessionsOpen.Peek()
		kit.Button(app, kit.ButtonProps{Key: "bots-sessions", Label: kit.Fixed(i18n.T("bots.sessions")), Tone: kit.PrimaryIf(sessionsOpen), OnClick: func() {
			open := !sessionsOpen
			m.SessionsOpen.Set(open)
			if open {
				m.LoadSessions(bot.ID)
			}
		}})
		kit.Button(app, kit.ButtonProps{Key: "bots-delete", Label: kit.Fixed(i18n.T("bots.delete")), OnClick: func() {
			m.DeleteOpen.Set(!m.DeleteOpen.Peek())
		}})
	})
}

func renameCard(app *state.App, m *Model, bot Task) {
	if !m.RenameOpen.Peek() {
		return
	}
	ui.Column().Style(cardStyle(app)).Children(func() {
		ui.Text(func() string { return i18n.T("bots.rename") }).Style(
			s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
		)
		textInput(app, m.RenameText, "bots-rename-input", i18n.T("bots.name"), i18n.T("bots.name"),
			func() { m.RenameBot(bot.ID) })
		errorLine(app, m.RenameErr.Peek())
		ui.Row().Style(s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "bots-rename-save", Label: kit.Fixed(i18n.T("bots.save")), Tone: kit.Primary, Disabled: func() bool {
				return strings.TrimSpace(m.RenameText.Peek()) == "" || m.BusyPeek("rename:"+bot.ID)
			}, OnClick: func() { m.RenameBot(bot.ID) }})
			kit.Link(app, "bots-rename-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.RenameOpen.Set(false) })
		})
	})
}

func lookCard(app *state.App, m *Model, bot Task) {
	if !m.LookOpen.Peek() {
		return
	}
	pal := app.Palette.Peek()
	ui.Column().Style(cardStyle(app)).Children(func() {
		ui.Text(func() string { return i18n.T("bots.faceEdit") }).Style(
			s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
		)
		avatar.LookPicker(pal, bot.Repo, m.Look(bot.ID), func(next avatar.Look) {
			m.SetLook(bot.ID, next)
		})
		ui.Text(func() string { return i18n.T("bots.faceBring") }).Style(
			s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Subtle),
		)
	})
}

func deleteCard(app *state.App, m *Model, bot Task) {
	if !m.DeleteOpen.Peek() {
		return
	}
	ui.Column().Style(cardStyle(app)).Children(func() {
		ui.Text(func() string { return i18n.T("bots.deleteTitle") }).Style(
			s.FontSize(13), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		ui.Text(func() string { return i18n.T("bots.deleteBody") }).Style(
			s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
		)
		ui.Row().Style(s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "bots-delete-confirm", Label: kit.Fixed(i18n.T("bots.delete")), Tone: kit.Primary, Disabled: func() bool {
				return m.BusyPeek("delete-bot:" + bot.ID)
			}, OnClick: func() { m.DeleteBot(bot.ID) }})
			kit.Link(app, "bots-delete-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.DeleteOpen.Set(false) })
		})
	})
}

func conversationsSection(app *state.App, m *Model, bot Task) {
	p := m.Payload.Peek()
	chats := BotChats(bot, p.Tasks)
	sectionTitle(app, fmt.Sprintf("%s · %d", i18n.T("bots.conversations"), len(chats)))
	if m.NewConvOpen.Peek() {
		newConversationCard(app, m, bot)
	}
	for _, chat := range chats {
		c := chat
		hovered := ui.NewSignal(false)
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(46), s.Padding(6, 10), s.Gap(10), s.Radius(8), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Key("bots-chat:" + c.ID).Role(ui.RoleButton).Label(c.Name()).
			OnHover(hovered.Set).OnClick(func() { m.app.Select(c.ID) }).Children(func() {
			ui.Box().Style(s.Width(28), s.Height(28)).Children(func() {
				botAvatar(app, m, c, 28, false)
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
				ui.Text(c.Name()).Style(
					s.FontSize(13), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(app.Palette.Get().Ink),
				)
				line := botLine(c, 0)
				if line.Text != "" {
					ui.Text(line.Text).Style(
						s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle),
					)
				}
			})
			if state := botStateLabel(c, 0); state != "" {
				ui.Text(state).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Muted))
			}
		})
	}
	if len(chats) == 0 && !m.NewConvOpen.Peek() {
		ui.Text(func() string { return i18n.T("bots.noConversations") }).Style(
			s.FontSize(12), s.Padding(4, 2), s.TextColor(app.Palette.Get().Subtle),
		)
	}
}

func newConversationCard(app *state.App, m *Model, bot Task) {
	ui.Column().Style(cardStyle(app)).Children(func() {
		ui.Text(func() string { return i18n.T("bots.newConversation") }).Style(
			s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
		)
		first := m.draft("newconv/" + bot.ID)
		label := i18n.T("bots.conversationFirst")
		textArea(app, first, "bots-conv-first", label, label, 1, 5, 140,
			func(k ui.TextKey) bool {
				if k.Key == ui.KeyEnter && k.Mods == 0 {
					m.NewConvText.Set(strings.TrimSpace(first.Peek()))
					m.CreateChat(bot.ID)
					return true
				}
				return false
			})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string { return i18n.T("bots.engine") }).Style(s.FontSize(12), s.TextColor(app.Palette.Get().Muted))
			for _, eng := range engineChoices(m, bot) {
				e := eng
				active := m.NewConvEngine.Peek() == e
				kit.Button(app, kit.ButtonProps{Key: "bots-conv-engine:" + e, Label: kit.Fixed(engineLabel(e)), Tone: kit.PrimaryIf(active), OnClick: func() { m.NewConvEngine.Set(e) }})
			}
		})
		switchRow(app, "bots-conv-bring", i18n.T("bots.conversationBring"), i18n.T("bots.conversationBringHint"), m.NewConvBring)
		errorLine(app, m.NewConvErr.Peek())
		ui.Row().Style(s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "bots-conv-start", Label: kit.Fixed(i18n.T("bots.conversationStart")), Tone: kit.Primary, Disabled: func() bool {
				return m.BusyPeek("newconv:"+bot.ID) || strings.TrimSpace(first.Get()) == ""
			}, OnClick: func() {
				m.NewConvText.Set(strings.TrimSpace(first.Peek()))
				m.CreateChat(bot.ID)
			}})
			kit.Link(app, "bots-conv-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.NewConvOpen.Set(false) })
		})
	})
}

func engineChoices(m *Model, bot Task) []string {
	info := m.Engines.Peek()
	var out []string
	seen := map[string]bool{}
	for _, e := range info.Engines {
		if e != "" && !seen[e] {
			seen[e] = true
			out = append(out, e)
		}
	}
	if cur := bot.Engine.IDValue(); cur != "" && !seen[cur] {
		out = append(out, cur)
	}
	if len(out) == 0 {
		if cur := bot.Engine.IDValue(); cur != "" {
			out = append(out, cur)
		}
	}
	return out
}

func engineSection(app *state.App, m *Model, bot Task) {
	sectionTitle(app, i18n.T("bots.engine"))
	cur := bot.Engine.IDValue()
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
		for _, eng := range engineChoices(m, bot) {
			e := eng
			active := cur == e
			kit.Button(app, kit.ButtonProps{Key: "bots-engine:" + e, Label: kit.Fixed(engineLabel(e)), Tone: kit.PrimaryIf(active), Disabled: func() bool {
				return m.BusyPeek("engine:" + bot.ID)
			}, OnClick: func() {
				if active {
					return
				}
				m.SetEngine(bot.ID, e)
			}})
		}
		if len(engineChoices(m, bot)) == 0 {
			ui.Text(func() string { return i18n.T("bots.noEngines") }).Style(
				s.FontSize(12), s.TextColor(app.Palette.Get().Subtle),
			)
		}
	})
	ui.Text(func() string { return i18n.T("bots.engineNote") }).Style(
		s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Subtle),
	)
}

func filesSection(app *state.App, m *Model, bot Task) {
	if !m.FilesOpen.Peek() {
		return
	}
	sectionTitle(app, i18n.T("bots.files"))
	for _, name := range []string{"SOUL.md", "MEMORY.md"} {
		file := name
		editing := m.FileEdit.Peek() == file
		conflict, hasConflict := m.FileConflict(bot.ID, file)
		base := m.FileBase(bot.ID, file)
		text := m.FileText(bot.ID, file)
		ui.Column().Style(cardStyle(app)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(file).Style(
					s.Font("monospace"), s.FontSize(12), s.FontWeight(s.Medium), s.Grow(1),
					s.TextColor(app.Palette.Get().Ink),
				)
				if !editing {
					kit.Link(app, "bots-file-edit:"+file, kit.Fixed(i18n.T("bots.edit")), func() { m.StartFileEdit(bot.ID, file) })
				}
			})
			if !editing {
				preview := strings.TrimSpace(text)
				if preview == "" {
					preview = i18n.T("bots.fileEmpty")
				}
				ui.ScrollView().Style(s.MaxHeight(160), s.Width(s.Fill)).Children(func() {
					ui.Text(func() string { return preview }).Selectable().Style(
						s.Font("monospace"), s.FontSize(12), s.LineHeight(1.45), s.Wrap(true),
						s.TextColor(func() s.Color {
							if strings.TrimSpace(m.FileText(bot.ID, file)) == "" {
								return app.Palette.Get().Subtle
							}
							return app.Palette.Get().Muted
						}),
					)
				})
				return
			}
			draftSig := m.draft("file/" + fileKey(bot.ID, file))
			label := file
			textArea(app, draftSig, "bots-file-text:"+file, label, label, 8, 30, 340, func(k ui.TextKey) bool {
				if k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
					m.SaveFile(bot.ID, file)
					return true
				}
				if k.Key == ui.KeyEscape {
					m.CloseFileEdit()
					return true
				}
				return false
			})
			errorLine(app, m.FileErr.Peek())
			if hasConflict {
				ui.Column().Style(
					s.Width(s.Fill), s.Padding(8, 10), s.Gap(6), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Menu }),
				).Children(func() {
					ui.Text(func() string { return i18n.T("bots.fileConflict") }).Style(
						s.FontSize(12), s.Wrap(true), s.TextColor(app.Palette.Get().Warning),
					)
					ui.ScrollView().Style(s.MaxHeight(120), s.Width(s.Fill)).Children(func() {
						ui.Text(func() string { return conflict }).Selectable().Style(
							s.Font("monospace"), s.FontSize(12), s.Wrap(true),
							s.TextColor(app.Palette.Get().Muted),
						)
					})
					ui.Row().Style(s.Gap(8), s.Wrap(true)).Children(func() {
						if strings.HasPrefix(conflict, base) {
							kit.Link(app, "bots-file-add:"+file, kit.Fixed(i18n.T("bots.fileAddAdded")), func() {
								m.MergeFileAdded(bot.ID, file)
							})
						}
						kit.Link(app, "bots-file-rebase:"+file, kit.Fixed(i18n.T("bots.fileUseLatest")), func() {
							m.ReloadFileLatest(bot.ID, file)
						})
					})
				})
			}
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "bots-file-save:" + file, Label: kit.Fixed(i18n.T("bots.save")), Tone: kit.Primary, Disabled: func() bool {
					return m.BusyPeek("file:" + fileKey(bot.ID, file))
				}, OnClick: func() { m.SaveFile(bot.ID, file) }})
				kit.Link(app, "bots-file-cancel:"+file, kit.Fixed(i18n.T("bots.cancel")), func() { m.CloseFileEdit() })
				if strings.TrimSpace(draftSig.Peek()) == strings.TrimSpace(base) && !hasConflict {
					ui.Text(func() string { return i18n.T("bots.noChanges") }).Style(
						s.FontSize(12), s.TextColor(app.Palette.Get().Subtle),
					)
				}
			})
		})
	}
}

func sessionsSection(app *state.App, m *Model, bot Task) {
	if !m.SessionsOpen.Peek() {
		return
	}
	sectionTitle(app, i18n.T("bots.sessions"))
	list := m.SessionsOf(bot.ID)
	if len(list) == 0 {
		ui.Text(func() string { return i18n.T("bots.noSessions") }).Style(
			s.FontSize(12), s.TextColor(app.Palette.Get().Subtle),
		)
		return
	}
	now := float64(time.Now().UnixMilli())
	for _, item := range list {
		sess := item
		hovered := ui.NewSignal(false)
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(44), s.Padding(6, 10), s.Gap(10), s.Radius(8), s.Align(s.Center),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Key("bots-session:" + sess.SessionID).Role(ui.RoleButton).Label(sess.Said).
			OnHover(hovered.Set).OnClick(func() {
			if sess.Blocked != "" || sess.Current {
				return
			}
			m.ResumeSession(bot.ID, sess.SessionID)
		}).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
				ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
					ui.Text(engineLabel(sess.Engine)).Style(
						s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
					)
					if sess.Model != "" {
						ui.Text(sess.Model).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Subtle))
					}
					ui.Text(tsLabel(sess.At, now)).Style(s.FontSize(11), s.TextColor(app.Palette.Get().Subtle))
					if sess.Current {
						ui.Text(func() string { return i18n.T("bots.sessionCurrent") }).Style(
							s.FontSize(11), s.TextColor(app.Palette.Get().Success),
						)
					}
				})
				line := sess.Said
				if line == "" {
					line = sess.SessionID
				}
				ui.Text(line).Style(s.FontSize(12), s.SingleLine(true), s.TextColor(app.Palette.Get().Muted))
			})
			if sess.Blocked != "" {
				why := sess.Why
				if why == "" {
					why = i18n.T("bots.sessionBlocked")
				}
				ui.Text(why).Style(s.FontSize(11), s.MaxWidth(260), s.TextColor(app.Palette.Get().Warning))
			} else if !sess.Current && !m.BusyPeek("resume:"+bot.ID) {
				ui.Text(func() string { return i18n.T("bots.sessionResume") }).Style(
					s.FontSize(12), s.TextColor(app.Palette.Get().Accent),
				)
			}
		})
	}
}

func newBotView(app *state.App, m *Model) {
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(8), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(app.Palette.Get().LineFaint),
	).Children(func() {
		kit.IconButton(app, kit.IconButtonProps{Key: "bots-new-back", Icon: "chevron-left", Label: kit.Fixed(i18n.T("bots.back")), OnClick: func() { m.CloseNewForm() }})
		ui.Text(func() string { return i18n.T("bots.fresh") }).Style(
			s.FontSize(14), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
		)
	})
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
			ui.Column().Style(
				s.Width(s.Fill), s.MaxWidth(640), s.Padding(18, 24, 40, 24), s.Gap(12),
			).Children(func() {
				ui.Dynamic(func() {
					_ = m.Engines.Get()
					_ = m.Busy.Get()
					_ = m.NewLookOpen.Get()
					_ = m.NewEngine.Get()
					_ = m.NewErr.Get()
					ui.Row().Style(s.Width(s.Fill), s.Gap(14), s.Align(s.Center)).Children(func() {
						ui.Box().Style(s.Width(64), s.Height(64)).Children(func() {
							ui.DynamicOn(func() string {
								l := m.NewLook.Get()
								return strings.TrimSpace(m.NewName.Get()) + "|" + l.Shape + "|" + l.Color + "|" + l.Face + "|" + l.Character
							}, func(string) {
								avatar.View(avatar.Props{
									Repo:   strings.TrimSpace(m.NewName.Peek()),
									Look:   m.NewLook.Peek(),
									Pose:   avatar.Idle,
									Size:   64,
									Ring:   app.Palette.Peek().Paper,
									Lively: true,
									Follow: true,
								})
							})
						})
						ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(6)).Children(func() {
							textInput(app, m.NewName, "bots-new-name", i18n.T("bots.name"), i18n.T("bots.name"), func() {})
							ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
								kit.Link(app, "bots-new-look", kit.Fixed(i18n.T("bots.faceEdit")), func() {
									m.NewLookOpen.Set(!m.NewLookOpen.Peek())
								})
								ui.Text(func() string { return i18n.T("bots.ownHint") }).Style(
									s.FontSize(12), s.Grow(1), s.SingleLine(true), s.TextColor(app.Palette.Get().Subtle),
								)
							})
						})
					})
					if m.NewLookOpen.Get() {
						ui.DynamicOn(func() string {
							l := m.NewLook.Get()
							return l.Shape + "|" + l.Color + "|" + l.Face + "|" + l.Character
						}, func(string) {
							pal := app.Palette.Peek()
							avatar.LookPicker(pal, "", m.NewLook.Peek(), func(next avatar.Look) {
								m.NewLook.Set(next)
							})
						})
					}
					textArea(app, m.NewPurpose, "bots-new-purpose", i18n.T("bots.purpose"),
						i18n.T("bots.purposeHint"), 2, 6, 180, nil)
					ui.Column().Style(cardStyle(app)).Children(func() {
						switchRow(app, "bots-new-checkins", i18n.T("bots.checkins"),
							i18n.T("bots.setupCheckins"), m.NewCheckins)
						switchRow(app, "bots-new-asks", i18n.T("bots.asksFirst"),
							i18n.T("bots.setupAsks"), m.NewAsks)
					})
					ui.Column().Style(cardStyle(app)).Children(func() {
						ui.Text(func() string { return i18n.T("bots.engine") }).Style(
							s.FontSize(12), s.FontWeight(s.Medium), s.TextColor(app.Palette.Get().Ink),
						)
						choices := m.Engines.Peek().Engines
						row := ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.Center))
						row.Children(func() {
							if len(choices) == 0 {
								ui.Text(func() string { return i18n.T("bots.engineDefault") }).Style(
									s.FontSize(12), s.TextColor(app.Palette.Get().Subtle),
								)
							}
							for _, eng := range choices {
								e := eng
								active := m.NewEngine.Peek() == e
								kit.Button(app, kit.ButtonProps{Key: "bots-new-engine:" + e, Label: kit.Fixed(engineLabel(e)), Tone: kit.PrimaryIf(active), OnClick: func() { m.NewEngine.Set(e) }})
							}
						})
					})
					errorLine(app, m.NewErr.Get())
					ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
						kit.Button(app, kit.ButtonProps{Key: "bots-new-create", Label: kit.Fixed(i18n.T("bots.create")), Tone: kit.Primary, Disabled: func() bool {
							return m.BusyPeek("create-bot") || strings.TrimSpace(m.NewName.Get()) == ""
						}, OnClick: func() { m.CreateBot() }})
						kit.Link(app, "bots-new-cancel", kit.Fixed(i18n.T("bots.cancel")), func() { m.CloseNewForm() })
					})
				})
			})
		})
	})
}
