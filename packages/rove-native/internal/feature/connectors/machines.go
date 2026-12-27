package connectors

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func markLabel(mark string, probe *githubProbe) string {
	login := ""
	if probe != nil && probe.Status != nil && probe.Status.Account != nil {
		login = *probe.Status.Account
	}
	return fill(markKey(mark), "login", login)
}

func markTone(mark string) string {
	switch mark {
	case markSame:
		return "success"
	case markDifferent, markOutdated:
		return "warning"
	case markSignedOut, markFailed, markDenied:
		return "error"
	}
	return "muted"
}

func machineDeviceFlow(app *state.App, m *model, alias string, status *githubStatus, busyKey string) {
	if status == nil || status.Login == nil {
		return
	}
	login := status.Login
	disabled := func() bool { return m.Machines.Peek().Busy != "" }
	switch login.State {
	case "failed":
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.ErrorLine(app, fill("connectors.githubLoginFailed", "error", login.Error))
			kit.Button(app, kit.ButtonProps{Key: "machine-dismiss:" + alias, Label: func() string { return i18n.T("connectors.githubDismiss") }, Disabled: disabled, OnClick: func() {
				m.machineCancel(alias)
			}})
		})
	case "syncing":
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.Note(app, i18n.T("connectors.githubSyncing"))
			kit.Button(app, kit.ButtonProps{Key: "machine-cancel:" + alias, Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: func() {
				m.machineCancel(alias)
			}})
		})
	default:
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(8), s.Padding(10), s.Radius(9),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			if login.Code == "" {
				kit.Note(app, i18n.T("connectors.githubLoading"))
				return
			}
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				code := login.Code
				ui.Box().Style(
					s.Padding(4, 10), s.Radius(7), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color { return app.Palette.Get().Surface }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
				).OnClick(func() { m.copyText(code) }).Key("machine-code-copy:" + alias).
					Role(ui.RoleButton).Label(func() string { return i18n.T("connectors.githubCodeHint") }).Children(func() {
					kit.Code(app, code)
				})
				openURLButton(app, "machine-open-url:"+alias,
					func() string { return fill("connectors.githubOpenUrl", "url", login.URL) }, login.URL)
				kit.Button(app, kit.ButtonProps{Key: "machine-cancel:" + alias, Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: func() {
					m.machineCancel(alias)
				}})
			})
		})
	}
}

func machinesCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Machines.Peek()
	gh := m.Github.Peek()
	rove := ""
	if gh.Loaded && gh.Err == "" && gh.Probe.Status != nil && gh.Probe.Status.Account != nil {
		rove = *gh.Probe.Status.Account
	}
	return card(app, flash, func() {
		cardHead(app, "device-desktop", i18n.T("connectors.machines"), i18n.T("connectors.machinesHint"))
		ui.Row().Style(s.Wrap(true), s.Gap(10), s.Align(s.Center)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "machines-add", Label: func() string { return i18n.T("connectors.machinesAdd") }, OnClick: m.machineAddOpen})
			kit.Button(app, kit.ButtonProps{Key: "machines-refresh", Label: func() string { return i18n.T("connectors.machinesRefresh") }, Disabled: func() bool { return v.Refreshing }, OnClick: m.loadMachines})
			if v.Refreshing {
				kit.Note(app, i18n.T("connectors.refreshing"))
			}
		})
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, fill("connectors.machinesFailed", "error", v.Err))
				kit.Button(app, kit.ButtonProps{Key: "machines-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadMachines})
			})
		}
		if v.Notice != "" {
			kit.SuccessLine(app, v.Notice)
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
		if !v.Loaded && v.Err == "" {
			kit.Note(app, i18n.T("connectors.loading"))
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(0), s.Radius(10), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			machineRowView(app, m, v, gh, "", i18n.T("connectors.thisMachine"), true, rove, 0)
			for i, row := range v.Rows {
				alias := row.Alias
				name := row.HostLabel
				if name == "" {
					name = alias
				}
				divider(app)
				machineRowView(app, m, v, gh, alias, name, false, rove, i+1)
			}
		})
		if cmd, ok := m.reg.Command("machines.manage"); ok {
			kit.LinkOff(app, "machines-manage", cmd.Title, nil, func() { cmd.Run(app) })
		}
		if v.Loaded && v.Err == "" && len(v.Rows) == 0 {
			kit.Note(app, i18n.T("connectors.machinesEmpty"))
			example()
		}
	})
}

func machineAddress(rows []machineRow, alias string, local bool) string {
	if local {
		return ""
	}
	for _, row := range rows {
		if row.Alias == alias {
			return row.Address
		}
	}
	return ""
}

func machineRowView(app *state.App, m *model, v machinesView, gh ghView, alias, name string, local bool, rove string, index int) {
	sz := kit.Type(app)
	var probe *githubProbe
	machineState := ""
	if local {
		if gh.Loaded {
			if gh.Err != "" {
				probe = &githubProbe{Reason: "failed", Message: gh.Err}
			} else {
				probe = &gh.Probe
			}
		}
	} else {
		for _, row := range v.Rows {
			if row.Alias == alias {
				machineState = row.State
				break
			}
		}
		if p, ok := v.Probes[alias]; ok {
			probe = &p
		}
	}
	mark := markOf(probe, machineState, rove)
	status := (*githubStatus)(nil)
	if probe != nil {
		status = probe.Status
	}
	busy := v.Busy != ""
	ui.Column().Style(s.Width(s.Fill), s.Padding(12, 14), s.Gap(8)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(10), s.Align(s.Center)).Children(func() {
			ui.Text(name).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.Pill(app, markLabel(mark, probe), markTone(mark))
			ui.Box().Style(s.Grow(1))
			if !local && (mark == markDifferent || mark == markSignedOut) && !loginBusy(status) {
				disabled := func() bool { return busy }
				if rove != "" {
					kit.LinkOff(app, "machine-sync:"+alias, func() string { return i18n.T("connectors.githubUseRove") },
						disabled, func() { m.machineSync(alias) })
				}
				kit.LinkOff(app, "machine-login:"+alias, func() string { return i18n.T("connectors.githubLoginThere") },
					disabled, func() { m.machineLogin(alias) })
			}
			if v.Busy == "sync:"+alias || v.Busy == "login:"+alias || v.Busy == "cancel:"+alias {
				kit.Note(app, i18n.T("connectors.refreshing"))
			}
			if !local {
				kit.MoreMenu(app, "machine-more:"+alias, func() string {
					return fill("connectors.machinesMore", "machine", name)
				}, func() []kit.MenuAction {
					cur := m.Machines.Peek()
					disabled := cur.Busy != ""
					return []kit.MenuAction{
						{Label: i18n.T("connectors.machinesRename"), Disabled: disabled, Run: func() {
							m.machineRenameOpen(alias, name)
						}},
						{Label: i18n.T("connectors.machinesRemove"), Danger: true, Disabled: disabled, Run: func() {
							m.machineRemoveOpen(alias, name)
						}},
					}
				})
			}
		})
		if rowAddress := machineAddress(v.Rows, alias, local); rowAddress != "" && rowAddress != name {
			kit.Fine(app, rowAddress)
		}
		if detail := githubDetailLine(status); detail != "" {
			kit.Note(app, detail)
		}
		if probe != nil && probe.Message != "" && probe.Status == nil {
			kit.Note(app, probe.Message)
		}
		if status != nil && status.Login != nil {
			if local {
				disabled := func() bool { return gh.Busy }
				switch status.Login.State {
				case "failed":
					kit.ErrorLine(app, fill("connectors.githubLoginFailed", "error", status.Login.Error))
					kit.Button(app, kit.ButtonProps{Key: "github-dismiss", Label: func() string { return i18n.T("connectors.githubDismiss") }, Disabled: disabled, OnClick: m.githubCancel})
				case "syncing":
					kit.Note(app, i18n.T("connectors.githubSyncing"))
					kit.Button(app, kit.ButtonProps{Key: "github-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: m.githubCancel})
				default:
					ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
						if status.Login.Code != "" {
							ui.Box().Style(
								s.Padding(4, 10), s.Radius(7), s.Cursor(s.CursorPointer),
								s.Background(func() s.Color { return app.Palette.Get().Inset }),
								s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
							).OnClick(func() { m.copyText(status.Login.Code) }).Key("github-code-copy").
								Role(ui.RoleButton).Label(func() string { return i18n.T("connectors.githubCodeHint") }).Children(func() {
								kit.Code(app, status.Login.Code)
							})
						}
						openURLButton(app, "github-open-url", func() string {
							return fill("connectors.githubOpenUrl", "url", status.Login.URL)
						}, status.Login.URL)
						kit.Button(app, kit.ButtonProps{Key: "github-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: m.githubCancel})
					})
				}
			} else {
				machineDeviceFlow(app, m, alias, status, "machine:"+alias)
			}
		}
		_ = index
	})
}
