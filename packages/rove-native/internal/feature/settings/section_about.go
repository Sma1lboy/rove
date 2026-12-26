package settings

import (
	"context"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:     "about",
		icon:   "info-circle",
		view:   aboutView,
		search: aboutSearch,
	})
}

func aboutSearch() []searchRow {
	return []searchRow{
		{id: "about.daemon", labelKey: "settings.about.daemon", keywords: "daemon version about 守护进程 版本 关于"},
		{id: "about.updateChannel", labelKey: "settings.about.updateChannel", hintKey: "settings.about.updates", keywords: "updates channel release 更新 渠道"},
		{id: "about.updateNotify", labelKey: "settings.about.updateNotify", keywords: "updates notify 更新 通知"},
		{id: "about.updateCheck", labelKey: "settings.about.check", keywords: "check updates 检查 更新"},
		{id: "about.signIn", labelKey: "settings.about.signIn", keywords: "sign in password token access 登录 密码"},
	}
}

type daemonInfo struct {
	DaemonVersion   *string `json:"daemonVersion"`
	BridgeVersion   string  `json:"bridgeVersion"`
	Stale           bool    `json:"stale"`
	TaskCount       *int    `json:"taskCount"`
	AttachedClients *int    `json:"attachedClients"`
}

type authStatus struct {
	Mode        string   `json:"mode"`
	Modes       []string `json:"modes"`
	HasPassword bool     `json:"hasPassword"`
	MinPassword int      `json:"minPassword"`
}

type aboutState struct {
	ctx       *ui.Context
	daemon    *loader[daemonInfo]
	auth      *loader[authStatus]
	mode      *ui.Signal[string]
	password  *ui.Signal[string]
	pwdErr    *ui.Signal[string]
	busy      *ui.Signal[bool]
	checking  *ui.Signal[bool]
	checkMsg  *ui.Signal[string]
	checkTone *ui.Signal[string]
}

func aboutFor(m *model) *aboutState {
	return m.stateOf("about", func() any {
		app := m.app
		return &aboutState{
			daemon:    newLoader[daemonInfo](app, "daemon.info", nil),
			auth:      newLoader[authStatus](app, "auth.status", nil),
			mode:      ui.NewSignal(""),
			password:  ui.NewSignal(""),
			pwdErr:    ui.NewSignal(""),
			busy:      ui.NewSignal(false),
			checking:  ui.NewSignal(false),
			checkMsg:  ui.NewSignal(""),
			checkTone: ui.NewSignal(""),
		}
	}).(*aboutState)
}

func (st *aboutState) toast(msg string) {
	if msg == "" || st.ctx == nil {
		return
	}
	st.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
}

func (st *aboutState) setAuth(mode, password string) {
	st.busy.Set(true)
	st.pwdErr.Set("")
	args := map[string]any{"mode": mode}
	if password != "" {
		args["password"] = password
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Token *string `json:"token"`
		}
		err := st.auth.app.Client.Request(ctx, "auth.setMode", args, &reply)
		st.auth.app.Post(func() {
			st.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				st.pwdErr.Set(msg)
				st.toast(msg)
				if cur := st.auth.data.Peek(); cur.Mode != "" {
					st.mode.Set(cur.Mode)
				}
				st.auth.reload()
				return
			}
			if reply.Token != nil && *reply.Token != "" {
				if st.ctx != nil {
					st.ctx.AddToast(ui.Toast{Title: i18n.Peek("settings.about.tokenReturned")})
				}
			} else if password != "" {
				if st.ctx != nil {
					st.ctx.AddToast(ui.Toast{Title: i18n.Peek("settings.about.passwordSaved")})
				}
			}
			st.password.Set("")
			st.auth.reload()
		})
	}()
}

func (st *aboutState) checkUpdates(m *model) {
	if st.checking.Peek() {
		return
	}
	st.checking.Set(true)
	st.checkMsg.Set("")
	st.checkTone.Set("")
	channel := m.current().str("updateChannel", "latest")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		var reply struct {
			Current string `json:"current"`
			Info    *struct {
				HasUpdate bool    `json:"hasUpdate"`
				Latest    string  `json:"latest"`
				Current   string  `json:"current"`
				Source    *string `json:"source"`
			} `json:"info"`
		}
		err := st.daemon.app.Client.Request(ctx, "update.check", map[string]any{"channel": channel}, &reply)
		st.daemon.app.Post(func() {
			st.checking.Set(false)
			if err != nil {
				st.checkMsg.Set(tfp("settings.about.checkFailed", "error", errorText(err)))
				st.checkTone.Set("error")
				return
			}
			if reply.Info == nil {
				st.checkMsg.Set(tfp("settings.about.checkFailed", "error", i18n.Peek("settings.about.daemonUnknown")))
				st.checkTone.Set("error")
				return
			}
			if reply.Info.HasUpdate {
				cur := reply.Info.Current
				if cur == "" {
					cur = reply.Current
				}
				st.checkMsg.Set(tfp("settings.about.updateAvailable", "current", cur, "latest", reply.Info.Latest))
				st.checkTone.Set("warn")
				return
			}
			cur := reply.Current
			if reply.Info.Current != "" {
				cur = reply.Info.Current
			}
			st.checkMsg.Set(tfp("settings.about.upToDate", "version", cur))
			st.checkTone.Set("ok")
		})
	}()
}

func aboutView(app *state.App, m *model) {
	sz := typeScale(app)
	st := aboutFor(m)
	if c := ui.Current(); c != nil {
		st.ctx = c
	}
	st.daemon.ensure()
	st.auth.ensure()
	ui.Watch(func() string {
		a := st.auth.data.Get()
		return a.Mode + "|" + strconv.FormatBool(a.HasPassword) + "|" + strconv.Itoa(a.MinPassword)
	}, func(_, _ string) {
		if st.mode.Peek() == "" || st.auth.data.Peek().Mode != "" {
			st.mode.Set(st.auth.data.Peek().Mode)
		}
	})
	if st.mode.Peek() == "" {
		if a := st.auth.data.Peek(); a.Mode != "" {
			st.mode.Set(a.Mode)
		}
	}
	ui.Watch(st.mode.Get, func(v, _ string) {
		if v == "" {
			return
		}
		cur := st.auth.data.Peek()
		if cur.Mode == v {
			return
		}
		if v == "password" && !cur.HasPassword {
			return
		}
		st.setAuth(v, "")
	})

	hello := func() *bridge.Hello {
		if c := app.Conn.Get(); c.Hello != nil {
			return c.Hello
		}
		return nil
	}

	settingGroup(app, "settings.about.groupRove",
		func() {
			settingRow(app, "about.computer", tr("settings.about.computer"), nil, func() {
				ui.Text(func() string {
					if h := hello(); h != nil && h.Host != "" {
						return h.Host
					}
					return "—"
				}).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		},
		func() {
			ui.Show(func() bool { return st.daemon.loaded.Get() == 1 }, func() {
				settingRow(app, "about.daemon", tr("settings.about.daemon"), func() string {
					d := st.daemon.data.Get()
					if d.DaemonVersion != nil && *d.DaemonVersion != "" {
						if d.Stale {
							return tf("settings.about.daemonStale", "version", *d.DaemonVersion)
						}
						return tf("settings.about.daemonCurrent", "version", *d.DaemonVersion)
					}
					return ""
				}, func() {
					ui.Text(func() string {
						d := st.daemon.data.Get()
						if d.DaemonVersion == nil || *d.DaemonVersion == "" {
							return i18n.T("settings.about.daemonUnknown")
						}
						return *d.DaemonVersion
					}).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.Column().Style(s.Padding(10, 14)).Children(func() {
					loaderStatus(app, st.daemon, "about-daemon", "settings.about.loadFailed", func() { st.daemon.reset() })
				})
			})
		},
		func() {
			settingRow(app, "about.client", tr("settings.about.client"), nil, func() {
				ui.Text(func() string {
					if h := hello(); h != nil && h.RoveVersion != "" {
						return h.RoveVersion
					}
					return "—"
				}).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		},
	)

	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		settingGroup(app, "settings.about.updates",
			func() {
				m.selectRow(app, "about.updateChannel", "settings.about.updateChannel", "settings.about.updateChannelHint", "updateChannel", "latest",
					func() []string { return []string{"latest", "next", "nightly"} },
					labelOfT("settings.about.updateChannel_"), nil)
			},
			func() {
				m.toggleRow(app, "about.updateNotify", "settings.about.updateNotify", "settings.about.updateNotifyHint", "updateNotify", true)
			},
			func() {
				settingRow(app, "about.updateCheck", tr("settings.about.check"), tr("settings.about.checkHint"), func() {
					settingButton(app, "about-check", func() string {
						if st.checking.Get() {
							return i18n.T("settings.about.checking")
						}
						return i18n.T("settings.about.checkAction")
					}, false, func() bool { return st.checking.Get() }, func() {
						st.checkUpdates(m)
					})
				})
			},
		)
		ui.Show(func() bool { return st.checkMsg.Get() != "" }, func() {
			ui.Text(func() string { return st.checkMsg.Get() }).Style(
				s.FontSize(sz.Meta), s.Padding(0, 14), s.Wrap(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					switch st.checkTone.Get() {
					case "ok":
						return p.Success
					case "warn":
						return p.Warning
					case "error":
						return p.Error
					}
					return p.Muted
				}),
			)
		}, func() {})
	})

	settingGroup(app, "settings.about.access", func() {
		ui.Show(func() bool { return st.auth.loaded.Get() == 1 }, func() {
			settingRow(app, "about.signIn", tr("settings.about.signIn"), func() string {
				mode := st.mode.Get()
				if mode == "" {
					mode = st.auth.data.Get().Mode
				}
				return i18n.T("settings.about.signInHint_" + mode)
			}, func() {
				ui.Dynamic(func() {
					modes := st.auth.data.Get().Modes
					if len(modes) == 0 {
						modes = []string{"open", "password", "token"}
					}
					ui.Row().Style(
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Radius(8), s.Padding(2), s.Gap(2), s.Align(s.Center),
					).Children(func() {
						for _, value := range modes {
							mode := value
							active := func() bool { return st.mode.Get() == mode }
							ui.Row().Style(
								s.Height(24), s.Padding(0, 10), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
								s.Cursor(s.CursorPointer),
								s.Background(func() s.Color {
									p := app.Palette.Get()
									if active() {
										return p.Paper
									}
									return s.Transparent
								}),
							).OnClick(func() {
								if !st.busy.Peek() {
									st.mode.Set(mode)
								}
							}).Key("about-signin-mode:" + mode).Role(ui.RoleButton).
								Label(tr("settings.about.signIn_" + mode)).Children(func() {
								ui.Text(tr("settings.about.signIn_"+mode)).Style(
									s.FontSize(sz.Meta), s.SingleLine(true),
									s.TextColor(func() s.Color {
										p := app.Palette.Get()
										if active() {
											return p.Ink
										}
										return p.Muted
									}),
								)
							})
						}
					})
				})
			})
			ui.Show(func() bool { return st.mode.Get() == "password" }, func() {
				cur := func() authStatus { return st.auth.data.Get() }
				settingRow(app, "about.password", func() string {
					if cur().HasPassword {
						return i18n.T("settings.about.passwordChange")
					}
					return i18n.T("settings.about.passwordSet")
				}, func() string {
					if msg := st.pwdErr.Get(); msg != "" {
						return msg
					}
					min := cur().MinPassword
					if min <= 0 {
						min = 8
					}
					return tf("settings.about.passwordHint", "min", strconv.Itoa(min))
				}, func() {
					input := ui.TextInput(st.password)
					input.Password(true)
					input.Placeholder(tr("settings.about.passwordField"))
					input.Label(tr("settings.about.passwordField"))
					input.Key("about-password")
					input.OnSubmit(func() { submitAboutPassword(st) })
					input.Style(s.Of(inputStyle(app), s.Width(180)))
					min := cur().MinPassword
					if min <= 0 {
						min = 8
					}
					settingButton(app, "about-password-save", tr("settings.about.passwordSave"), true,
						func() bool {
							if st.busy.Get() {
								return true
							}
							return len(st.password.Get()) < min
						}, func() { submitAboutPassword(st) })
				})
			}, func() {})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, st.auth, "about-auth", "settings.about.loadFailed", func() { st.auth.reset() })
			})
		})
	})
}

func submitAboutPassword(st *aboutState) {
	pwd := st.password.Peek()
	cur := st.auth.data.Peek()
	min := cur.MinPassword
	if min <= 0 {
		min = 8
	}
	if len(pwd) < min {
		return
	}
	st.setAuth("password", pwd)
}
