package settings

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "connectors",
		icon:   "plug-connected",
		view:   connectorsView,
		search: connectorsSearch,
	})
}

func connectorsSearch() []searchRow {
	return []searchRow{
		{id: "connectors.github", labelKey: "settings.connectors.github", hintKey: "settings.connectors.githubHint", keywords: "github login ssh connector 连接器 登录"},
		{id: "connectors.chat", labelKey: "settings.connectors.chat", hintKey: "settings.connectors.chatHint", keywords: "lark wechat chat connector 聊天 连接器"},
	}
}

type chatConnector struct {
	ID          string `json:"id"`
	Connected   bool   `json:"connected"`
	Connectable bool   `json:"connectable"`
	Account     string `json:"account"`
	BotTaskID   string `json:"botTaskId"`
	BotName     string `json:"botName"`
}

type chatList struct {
	Connectors []chatConnector `json:"connectors"`
}

type githubLogin struct {
	State string `json:"state"`
	Code  string `json:"code"`
	URL   string `json:"url"`
	Error string `json:"error"`
}

type githubSSH struct {
	OK     bool   `json:"ok"`
	User   string `json:"user"`
	Detail string `json:"detail"`
}

type githubStatus struct {
	Git        *string      `json:"git"`
	Gh         *string      `json:"gh"`
	Account    *string      `json:"account"`
	AuthDetail string       `json:"authDetail"`
	Protocol   *string      `json:"protocol"`
	SSH        githubSSH    `json:"ssh"`
	Login      *githubLogin `json:"login"`
}

type githubProbe struct {
	Status  *githubStatus `json:"status"`
	Reason  string        `json:"reason"`
	Message string        `json:"message"`
}

type connectorsState struct {
	ctx         *ui.Context
	chats       *loader[chatList]
	gh          *loader[githubProbe]
	busy        *ui.Signal[bool]
	err         *ui.Signal[string]
	confirmOpen *ui.Signal[bool]
	confirmKind *ui.Signal[string]
	confirmID   *ui.Signal[string]
	confirmName *ui.Signal[string]
}

func connectorsFor(m *model) *connectorsState {
	return m.stateOf("connectors", func() any {
		app := m.app
		return &connectorsState{
			chats:       newLoader[chatList](app, "connectors.chat", nil),
			gh:          newLoader[githubProbe](app, "github.status", map[string]any{}),
			busy:        ui.NewSignal(false),
			err:         ui.NewSignal(""),
			confirmOpen: ui.NewSignal(false),
			confirmKind: ui.NewSignal(""),
			confirmID:   ui.NewSignal(""),
			confirmName: ui.NewSignal(""),
		}
	}).(*connectorsState)
}

func (cs *connectorsState) reload() {
	cs.chats.reload()
	cs.gh.reload()
}

func (cs *connectorsState) toast(msg string) {
	if msg == "" || cs.ctx == nil {
		return
	}
	cs.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
}

func (cs *connectorsState) act(op string, args map[string]any, done func(ok bool, message string)) {
	cs.busy.Set(true)
	cs.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var raw json.RawMessage
		reqErr := cs.chats.app.Client.Request(ctx, op, args, &raw)
		var outcome struct {
			OK      *bool  `json:"ok"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(raw, &outcome)
		cs.chats.app.Post(func() {
			cs.busy.Set(false)
			if reqErr != nil {
				msg := errorText(reqErr)
				cs.err.Set(msg)
				cs.toast(msg)
				cs.reload()
				if done != nil {
					done(false, msg)
				}
				return
			}
			if outcome.OK != nil && !*outcome.OK {
				cs.err.Set(outcome.Message)
				cs.toast(outcome.Message)
				cs.reload()
				if done != nil {
					done(false, outcome.Message)
				}
				return
			}
			cs.reload()
			if done != nil {
				done(true, outcome.Message)
			}
		})
	}()
}

func connectorsView(app *state.App, m *model) {
	sz := typeScale(app)
	cs := connectorsFor(m)
	if c := ui.Current(); c != nil {
		cs.ctx = c
	}
	cs.chats.ensure()
	cs.gh.ensure()
	confirmDialog(app, "connectors-confirm", cs.confirmOpen,
		func() string {
			if cs.confirmKind.Get() == "github" {
				return i18n.T("settings.connectors.githubLogout")
			}
			return i18n.T("settings.connectors.disconnect")
		},
		func() string {
			if cs.confirmKind.Get() == "github" {
				return i18n.T("settings.connectors.githubLogoutAsk")
			}
			return tf("settings.connectors.disconnectAsk", "name", cs.confirmName.Get())
		},
		func() string {
			if cs.confirmKind.Get() == "github" {
				return i18n.T("settings.connectors.githubLogout")
			}
			return i18n.T("settings.connectors.disconnect")
		}, true, func() {
			if cs.confirmKind.Peek() == "github" {
				cs.act("github.logout", map[string]any{}, nil)
			} else {
				cs.act("connectors.chatDisconnect", map[string]any{"id": cs.confirmID.Peek()}, nil)
			}
		})

	settingGroup(app, "",
		func() {
			ui.Show(func() bool { return cs.gh.loaded.Get() == 1 }, func() {
				connectorsGithubRow(app, cs)
			}, func() {
				ui.Column().Style(s.Padding(10, 14)).Children(func() {
					loaderStatus(app, cs.gh, "conn-github", "settings.about.loadFailed", func() { cs.gh.reset() })
				})
			})
		},
	)

	settingGroupFoot(app, "settings.connectors.chat", func() string {
		return i18n.T("settings.connectors.chatHint") + "\n" + i18n.T("settings.connectors.note")
	}, func() {
		ui.Show(func() bool { return cs.chats.loaded.Get() == 1 }, func() {
			rows := func() []chatConnector { return cs.chats.data.Get().Connectors }
			ui.Show(func() bool { return len(rows()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
					ui.Text(tr("settings.connectors.empty")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(rows, func(c chatConnector) string { return c.ID }, func(c chatConnector) {
					withDivider(app, func() bool {
						list := cs.chats.data.Get().Connectors
						return len(list) == 0 || list[0].ID == c.ID
					}, func() { connectorsChatRow(app, cs, c) })
				})
			})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, cs.chats, "conn-chat", "settings.about.loadFailed", func() { cs.chats.reset() })
			})
		})
	})
}

func connectorsGithubRow(app *state.App, cs *connectorsState) {
	sz := typeScale(app)
	gh := cs.gh
	probe := func() githubProbe { return gh.data.Get() }
	statusText := func() string {
		p := probe()
		if p.Status == nil {
			if p.Message != "" {
				return p.Message
			}
			if p.Reason != "" {
				return p.Reason
			}
			return i18n.T("settings.connectors.githubLoading")
		}
		st := p.Status
		if st.Gh == nil || *st.Gh == "" {
			return i18n.T("settings.connectors.githubNoGh")
		}
		if st.Account == nil || *st.Account == "" {
			return i18n.T("settings.connectors.githubSignedOut")
		}
		return tf("settings.connectors.githubSignedIn", "account", *st.Account)
	}
	hintText := func() string {
		st := probe().Status
		if st == nil {
			return ""
		}
		protocol := "—"
		if st.Protocol != nil && *st.Protocol != "" {
			protocol = *st.Protocol
		}
		detail := st.AuthDetail
		if st.SSH.Detail != "" {
			if detail != "" {
				detail += " · "
			}
			detail += st.SSH.Detail
		}
		if detail == "" {
			return ""
		}
		if strings.EqualFold(protocol, detail) {
			return detail
		}
		return tf("settings.connectors.githubDetail", "protocol", protocol, "detail", detail)
	}
	settingRow(app, "connectors.github", tr("settings.connectors.github"),
		func() string {
			text := statusText()
			if hint := hintText(); hint != "" {
				return text + " · " + hint
			}
			return text
		}, func() {
			ui.DynamicOn(func() string {
				p := gh.data.Get()
				if p.Status == nil {
					return "none"
				}
				acct := ""
				if p.Status.Account != nil {
					acct = *p.Status.Account
				}
				ghBin := ""
				if p.Status.Gh != nil {
					ghBin = *p.Status.Gh
				}
				login := ""
				if p.Status.Login != nil {
					login = p.Status.Login.State
				}
				return ghBin + "|" + acct + "|" + login
			}, func(string) {
				st := gh.data.Peek().Status
				if st == nil {
					settingButton(app, "github-refresh", tr("settings.connectors.refresh"), false,
						func() bool { return cs.busy.Get() }, func() { gh.reload() })
					return
				}
				if login := st.Login; login != nil && (login.State == "pending" || login.State == "syncing") {
					if login.State == "syncing" {
						ui.Text(tr("settings.connectors.githubSyncing")).Style(
							s.FontSize(sz.Meta),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
					settingButton(app, "github-cancel", tr("settings.cancel"), false,
						func() bool { return cs.busy.Get() }, func() {
							cs.act("github.login", map[string]any{"cancel": true}, nil)
						})
					return
				}
				if st.Account != nil && *st.Account != "" {
					settingButton(app, "github-logout", tr("settings.connectors.githubLogout"), false,
						func() bool { return cs.busy.Get() }, func() {
							cs.confirmKind.Set("github")
							cs.confirmID.Set("")
							cs.confirmName.Set("GitHub")
							cs.confirmOpen.Set(true)
						})
					return
				}
				settingButton(app, "github-login", tr("settings.connectors.githubLogin"), true,
					func() bool { return cs.busy.Get() }, func() {
						cs.act("github.login", map[string]any{}, nil)
					})
			})
		})
	ui.Show(func() bool {
		st := probe().Status
		return st != nil && st.Login != nil && st.Login.Code != "" && st.Login.State != "failed"
	}, func() {
		rowDivider(app)
		ui.Column().Style(s.Width(s.Fill), s.Padding(10, 14), s.Gap(6)).Children(func() {
			ui.Text(func() string {
				st := probe().Status
				if st == nil || st.Login == nil {
					return ""
				}
				return tf("settings.connectors.githubOpenUrl", "url", st.Login.URL)
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
			ui.Row().Style(s.Align(s.Center), s.Gap(6)).Children(func() {
				ui.Text(tr("settings.connectors.githubCode")).Style(
					s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Box().Style(
					s.Padding(2, 8), s.Radius(5),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					ui.Text(func() string {
						st := probe().Status
						if st == nil || st.Login == nil {
							return ""
						}
						return st.Login.Code
					}).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			})
		})
	}, func() {})
	ui.Show(func() bool {
		st := probe().Status
		return st != nil && st.Login != nil && st.Login.State == "failed" && st.Login.Error != ""
	}, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
			ui.Text(func() string {
				st := probe().Status
				if st == nil || st.Login == nil {
					return ""
				}
				login := st.Login
				return tf("settings.connectors.chatConnectFailed", "message", login.Error)
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		})
	}, func() {})
}

func connectionsChatName(id string) string {
	key := "settings.connectors.chatName_" + id
	if i18n.Has(i18n.Current(), key) {
		return i18n.T(key)
	}
	return id
}

func connectionsChatNamePeek(id string) string {
	key := "settings.connectors.chatName_" + id
	if text := i18n.Peek(key); text != key {
		return text
	}
	return id
}

func connectorsChatRow(app *state.App, cs *connectorsState, c chatConnector) {
	name := func() string { return connectionsChatName(c.ID) }
	settingRow(app, "connectors.chat."+c.ID, name, func() string {
		cur := cs.chats.data.Get().Connectors
		for _, it := range cur {
			if it.ID == c.ID {
				if it.Connected {
					if it.Account != "" {
						return i18n.T("settings.connectors.connected") + " · " + it.Account
					}
					return i18n.T("settings.connectors.connected")
				}
				return i18n.T("settings.connectors.disconnected")
			}
		}
		return i18n.T("settings.connectors.disconnected")
	}, func() {
		connected := func() bool {
			cur := cs.chats.data.Get().Connectors
			for _, it := range cur {
				if it.ID == c.ID {
					return it.Connected
				}
			}
			return false
		}
		ui.Show(connected, func() {
			settingButton(app, "connector-disconnect:"+c.ID, tr("settings.connectors.disconnect"), false,
				func() bool { return cs.busy.Get() }, func() {
					cs.confirmKind.Set("chat")
					cs.confirmID.Set(c.ID)
					cs.confirmName.Set(connectionsChatNamePeek(c.ID))
					cs.confirmOpen.Set(true)
				})
		}, func() {
			settingButton(app, "connector-connect:"+c.ID, tr("settings.connectors.connect"), false,
				func() bool { return cs.busy.Get() }, func() {
					cs.act("connectors.chatConnect", map[string]any{"id": c.ID}, nil)
				})
		})
	})
}
