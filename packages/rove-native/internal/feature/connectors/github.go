package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func githubSignedIn(status *githubStatus) bool {
	return status != nil && status.Account != nil && *status.Account != ""
}

func githubStatusLine(probe githubProbe, loaded bool) (string, string) {
	if !loaded {
		return i18n.T("connectors.githubLoading"), "muted"
	}
	if probe.Status == nil {
		mark := markOf(&probe, "", "")
		text := fill(markKey(mark), "login", "")
		if mark == markFailed || mark == markOffline || mark == markDenied || mark == markOutdated {
			return text, "warning"
		}
		return text, "muted"
	}
	st := probe.Status
	if st.Gh == nil || *st.Gh == "" {
		return i18n.T("connectors.githubNoGh"), "warning"
	}
	if !githubSignedIn(st) {
		return i18n.T("connectors.githubSignedOut"), "warning"
	}
	return "@" + *st.Account, "success"
}

func githubDetailLine(status *githubStatus) string {
	if status == nil || status.Gh == nil || *status.Gh == "" {
		return ""
	}
	ssh := "✗"
	if status.SSH.OK {
		ssh = strings.TrimSpace("✓ " + status.SSH.User)
	}
	protocol := "—"
	if status.Protocol != nil && *status.Protocol != "" {
		protocol = *status.Protocol
	}
	return fill("connectors.githubDetail", "protocol", protocol, "ssh", ssh)
}

func githubDeviceFlow(app *state.App, m *model, v ghView) {
	login := v.Probe.Status.Login
	if login == nil {
		return
	}
	disabled := func() bool { return v.Busy }
	switch login.State {
	case "failed":
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.ErrorLine(app, fill("connectors.githubLoginFailed", "error", login.Error))
			kit.Button(app, kit.ButtonProps{Key: "github-dismiss", Label: func() string { return i18n.T("connectors.githubDismiss") }, Disabled: disabled, OnClick: m.githubCancel})
		})
	case "syncing":
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			kit.Note(app, i18n.T("connectors.githubSyncing"))
			kit.Button(app, kit.ButtonProps{Key: "github-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: m.githubCancel})
		})
	default:
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(10), s.Padding(12), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			if login.Code == "" {
				kit.Note(app, i18n.T("connectors.githubLoading"))
				return
			}
			ui.Row().Style(s.Wrap(true), s.Gap(10), s.Align(s.Center)).Children(func() {
				code := login.Code
				ui.Box().Style(
					s.Padding(5, 12), s.Radius(7), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color { return app.Palette.Get().Surface }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
				).OnClick(func() { m.copyText(code) }).Key("github-code-copy").
					Role(ui.RoleButton).Label(func() string { return i18n.T("connectors.githubCodeHint") }).
					Tooltip(func() string { return i18n.T("connectors.githubCodeHint") }).Children(func() {
					ui.Text(code).Style(
						s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Display), s.FontWeight(s.Semibold),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
				kit.Button(app, kit.ButtonProps{Key: "github-code-copy-button", Label: func() string { return i18n.T("connectors.copy") }, Disabled: disabled, OnClick: func() { m.copyText(code) }})
			})
			url := login.URL
			if url == "" {
				url = "https://github.com/login/device"
			}
			openURLButton(app, "github-open-url",
				func() string { return fill("connectors.githubOpenUrl", "url", url) }, url)
			kit.Button(app, kit.ButtonProps{Key: "github-cancel", Label: func() string { return i18n.T("connectors.cancel") }, Disabled: disabled, OnClick: m.githubCancel})
		})
	}
}

func githubCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Github.Peek()
	status := v.Probe.Status
	return card(app, flash, func() {
		signedIn := githubSignedIn(status)
		cardHead(app, "brand-github", "GitHub", i18n.T("connectors.githubDescription"), func() {
			if !signedIn {
				return
			}
			kit.MoreMenu(app, "github-more", func() string {
				return fill("connectors.moreFor", "name", "GitHub")
			}, func() []kit.MenuAction {
				cur := m.Github.Peek()
				return []kit.MenuAction{
					{Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: cur.Busy, Run: func() {
						m.updateGithub(func(g *ghView) { g.Confirming = true; g.Error = "" })
					}},
				}
			})
		})
		if !signedIn {
			example()
		}
		text, tone := githubStatusLine(v.Probe, v.Loaded)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			kit.Pill(app, text, tone)
			if v.Busy {
				kit.Note(app, i18n.T("connectors.refreshing"))
			}
			if v.Loaded && v.Probe.Message != "" && v.Probe.Status == nil {
				kit.Note(app, v.Probe.Message)
			}
		})
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, v.Err)
				kit.Button(app, kit.ButtonProps{Key: "github-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadGithub})
			})
		}
		if detail := githubDetailLine(v.Probe.Status); detail != "" {
			kit.Note(app, detail)
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
		if status != nil && !githubSignedIn(status) && status.Login != nil {
			githubDeviceFlow(app, m, v)
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			if !githubSignedIn(status) && status != nil && !loginBusy(status) {
				disabled := func() bool { return v.Busy }
				kit.Button(app, kit.ButtonProps{Key: "github-connect", Label: func() string { return i18n.T("connectors.githubConnect") }, Tone: kit.Primary, Disabled: disabled, OnClick: m.githubLogin})
				kit.Note(app, i18n.T("connectors.githubUses"))
			}
			kit.Button(app, kit.ButtonProps{Key: "github-check", Label: func() string { return i18n.T("connectors.githubReload") }, OnClick: m.loadGithub})
		})
		if v.Confirming {
			confirmBlock(app, "github-logout", i18n.T("connectors.githubDisconnectBody"),
				i18n.T("connectors.githubLogout"), v.Busy,
				m.githubLogout, func() { m.updateGithub(func(g *ghView) { g.Confirming = false }) })
		}
		ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
			kit.Note(app, i18n.T("connectors.tipMachines"))
			kit.LinkOff(app, "github-tip-machines", func() string { return i18n.T("connectors.tipMachinesGo") }, nil, func() {
				m.selectConnector("machines")
			})
		})
	})
}
