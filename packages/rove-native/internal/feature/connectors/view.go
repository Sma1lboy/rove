package connectors

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "connectors",
		Title: func() string { return i18n.T("connectors.title") },
		Icon:  "plug-connected",
		View:  View,
	})
}

func View(app *state.App, r *feature.Registry) {
	m := modelFor(app)
	m.reg = r
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	m.mount()
	ui.OnCleanup(func() {
		m.cancelPoll()
		m.cancelFlash()
		m.leaveCards()
		m.pollKind = ""
	})
	ui.Watch(func() string { return app.ConnectorFocus.Get() }, func(v, _ string) {
		if v != "" {
			m.takeFocus(v)
		}
	})
	if c := ui.Current(); c != nil {
		cancel := c.After(1500*time.Millisecond, func() {
			m.Late.Set(true)
			m.afterStatus()
		})
		ui.OnCleanup(cancel)
	} else {
		m.Late.Set(true)
		m.afterStatus()
	}
	ui.Watch(func() state.ConnStatus { return app.Conn.Get().Status }, func(v, prev state.ConnStatus) {
		if v == state.Open && prev != state.Open {
			m.reloadAll()
		}
	})
	ui.Watch(m.ChatBotPick.Get, func(v, _ string) {
		id := m.Selected.Peek()
		if id != "lark" && id != "weixin" {
			return
		}
		row := chatRow(m.Chats.Peek().Rows, id)
		if row == nil || row.BotTaskID == v {
			return
		}
		m.chatSetBot(id, v)
	})
	ui.Watch(m.MCPEnabled.Get, func(v, _ bool) {
		cur := m.MCP.Peek()
		if cur.Have && !cur.Busy && v != cur.Status.Enabled {
			m.mcpConfigure(map[string]any{"enabled": v})
		}
	})
	ui.Watch(m.MCPMode.Get, func(v, _ string) {
		cur := m.MCP.Peek()
		if cur.Have && !cur.Busy && v != "" && v != cur.Status.Mode {
			m.mcpConfigure(map[string]any{"mode": v})
		}
	})
	connectorDialogs(app, m)
	ui.WatchFunc(func() string {
		sel := m.Selected.Get()
		ph := m.Phones.Get()
		gh := m.Github.Get()
		ma := m.Machines.Get()
		if sel == "phone" && ph.Loaded && ph.Err == "" {
			if ph.Pushed {
				return "phone60"
			}
			return "phone5"
		}
		if loginBusy(gh.Probe.Status) {
			return "login2"
		}
		for _, probe := range ma.Probes {
			if loginBusy(probe.Status) {
				return "login2"
			}
		}
		if sel == "machines" {
			return "machines10"
		}
		return ""
	}, func(key, _ string) {
		switch key {
		case "phone5":
			m.setPoll("phone5", 5*time.Second)
		case "phone60":
			m.setPoll("phone60", 60*time.Second)
		case "login2":
			m.setPoll("login2", 2*time.Second)
		case "machines10":
			m.setPoll("machines10", 10*time.Second)
		default:
			m.setPoll("", 0)
		}
	}, nil)
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = app.Conn.Get()
		_ = m.Selected.Get()
		_ = m.Flash.Get()
		_ = m.Placed.Get()
		_ = m.Github.Get()
		_ = m.Phones.Get()
		_ = m.Chats.Get()
		_ = m.E2B.Get()
		_ = m.Machines.Get()
		_ = m.Inbox.Get()
		_ = m.MCP.Get()
		_ = m.ChatEditing.Get()
		_ = m.BotConfirm.Get()
		_ = m.InboxNewOpen.Get()
		_ = m.InboxNewAgent.Get()
		_ = m.InboxHookMode.Get()
		_ = m.InboxSecret.Get()
		_ = m.InboxHookMade.Get()
		_ = m.ChatBotPick.Get()
		_ = m.MCPEnabled.Get()
		_ = m.MCPMode.Get()
		_ = app.Tasks.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			header(app, m)
			if app.Conn.Get().Status != state.Open {
				ui.Row().Style(
					s.Width(s.Fill), s.Padding(8, 24), s.Gap(8), s.Align(s.Center),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				).Children(func() {
					kit.WarningLine(app, i18n.T("connectors.offline"))
				})
			}
			ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				picker(app, m)
				ui.Box().Style(s.Width(1), s.Height(s.Fill), s.Background(func() s.Color { return app.Palette.Get().LineFaint }))
				detail(app, m)
			})
		})
	})
}

func header(app *state.App, m *model) {
	sz := kit.Type(app)
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(58), s.Padding(14, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(func() string { return i18n.T("connectors.title") }).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return i18n.T("connectors.note") }).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		kit.IconButton(app, kit.IconButtonProps{Key: "connectors-refresh", Icon: "refresh", Label: func() string { return i18n.T("connectors.refresh") }, OnClick: m.reloadAll})
	})
}

func connectorTitle(id string) string {
	switch id {
	case "github":
		return "GitHub"
	case "phone":
		return i18n.T("connectors.phone")
	case "lark":
		return i18n.T("connectors.larkName")
	case "weixin":
		return i18n.T("connectors.weixinName")
	case "e2b":
		return i18n.T("connectors.e2bTitle")
	case "machines":
		return i18n.T("connectors.machines")
	case "inbox":
		return i18n.T("connectors.inboxTitle")
	case "mcp":
		return i18n.T("connectors.mcpTitle")
	}
	return id
}

func connectorIcon(id string) string {
	switch id {
	case "github":
		return "brand-github"
	case "phone":
		return "device-mobile"
	case "lark":
		return "brand-lark"
	case "weixin":
		return "brand-wechat"
	case "e2b":
		return "cloud-computing"
	case "machines":
		return "device-desktop"
	case "inbox":
		return "inbox"
	case "mcp":
		return "plug-connected"
	}
	return "puzzle"
}

type rowLabel struct {
	Text string
	Warn bool
}

func (m *model) rowLabel(id string) rowLabel {
	switch id {
	case "github":
		gh := m.Github.Peek()
		if gh.Loaded && gh.Err == "" && gh.Probe.Status != nil && gh.Probe.Status.Account != nil && *gh.Probe.Status.Account != "" {
			return rowLabel{Text: "@" + *gh.Probe.Status.Account}
		}
	case "phone":
		ph := m.Phones.Peek()
		if ph.Loaded && ph.Err == "" && len(ph.Phones) > 0 {
			return rowLabel{Text: fill("connectors.rowPaired", "count", fmt.Sprint(len(ph.Phones)))}
		}
	case "e2b":
		e2b := m.E2B.Peek()
		if e2b.Loaded && e2b.Err == "" && e2b.Status.Key != nil {
			return rowLabel{Text: i18n.T("connectors.rowConnected")}
		}
	case "lark", "weixin":
		ch := m.Chats.Peek()
		if ch.Loaded && ch.Err == "" {
			row := chatRow(ch.Rows, id)
			if row == nil {
				return rowLabel{}
			}
			if _, _, down := chatHealth(row); down {
				return rowLabel{Text: i18n.T("connectors.cue"), Warn: true}
			}
			if row.Connected {
				if row.BotTaskID == "" {
					return rowLabel{Text: i18n.T("connectors.rowNoBot"), Warn: true}
				}
				name := row.BotName
				if name == "" {
					name = i18n.T("connectors.rowConnected")
				}
				return rowLabel{Text: name}
			}
		}
	}
	return rowLabel{}
}

func picker(app *state.App, m *model) {
	sz := kit.Type(app)
	ui.Column().Style(
		s.Width(330), s.Height(s.Fill), s.MinHeight(0), s.NoShrink(true),
		s.Padding(0, 10, 8, 16),
	).Children(func() {
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(4, 0, 16, 0)).Children(func() {
				rows := m.rows()
				if !m.Placed.Get() {
					ui.Text(func() string { return i18n.T("connectors.loading") }).Style(
						s.FontSize(sz.Meta), s.Padding(8, 6),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					for i := 0; i < max(6, len(rows)); i++ {
						ui.Box().Style(
							s.Width(s.Fill), s.Height(48), s.Radius(9),
							s.Background(func() s.Color { return app.Palette.Get().Inset }),
						)
					}
					return
				}
				on := m.onMap()
				shown := m.shown()
				flash := m.Flash.Get()
				for _, group := range groupConnectors(rows, on) {
					ui.Text(func() string { return i18n.T("connectors.group." + group.ID) }).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Padding(8, 6, 4, 6),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					for _, id := range group.Items {
						pickerRow(app, m, id, id == shown, flash == id, m.rowLabel(id))
					}
				}
			})
		})
	})
}

func pickerRow(app *state.App, m *model, id string, selected, flash bool, stateLabel rowLabel) {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	title := connectorTitle(id)
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(8, 10), s.Radius(10), s.Gap(10),
		s.Align(s.Start), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if selected {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if flash {
				return p.Accent
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() { m.selectConnector(id) }).
		Key("connector-row:" + id).Role(ui.RoleButton).Label(title).Children(func() {
		ui.Box().Style(s.Width(24), s.Height(24), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			markIcon(app, connectorIcon(id), 22)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return i18n.T("connectors.rowNote." + id) }).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.Shrink(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		if stateLabel.Text != "" {
			ui.Text(stateLabel.Text).Style(
				s.NoShrink(true), s.MaxWidth(110), s.FontSize(sz.Meta), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if stateLabel.Warn {
						return p.Warning
					}
					return p.Muted
				}),
			)
		}
	})
}

func detail(app *state.App, m *model) {
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Height(s.Fill), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
			ui.Column().Style(
				s.Grow(1), s.MinWidth(0), s.MaxWidth(780), s.Padding(18, 24, 40, 24), s.Gap(14),
			).Children(func() {
				shown := m.shown()
				flash := m.Flash.Get() == shown
				example := func() { _ = connectorExample(app, shown) }
				switch shown {
				case "github":
					githubCard(app, m, flash, example)
				case "phone":
					phoneCard(app, m, flash, example)
				case "lark", "weixin":
					chatCard(app, m, shown, flash, example)
				case "e2b":
					e2bCard(app, m, flash, example)
				case "machines":
					machinesCard(app, m, flash, example)
				case "inbox":
					inboxCard(app, m, flash, example)
				case "mcp":
					mcpCard(app, m, flash, example)
				}
			})
		})
	})
}
