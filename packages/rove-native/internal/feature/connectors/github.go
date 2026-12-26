package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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
			errorLine(app, fill("connectors.githubLoginFailed", "error", login.Error))
			secondaryButton(app, "github-dismiss", func() string { return i18n.T("connectors.githubDismiss") }, disabled, m.githubCancel)
		})
	case "syncing":
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			noteText(app, i18n.T("connectors.githubSyncing"))
			secondaryButton(app, "github-cancel", func() string { return i18n.T("connectors.cancel") }, disabled, m.githubCancel)
		})
	default:
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(10), s.Padding(12), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			if login.Code == "" {
				noteText(app, i18n.T("connectors.githubLoading"))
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
						s.Font(theme.MonoFont), s.FontSize(typeScale(app).Display), s.FontWeight(s.Semibold),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
				secondaryButton(app, "github-code-copy-button",
					func() string { return i18n.T("connectors.copy") }, disabled,
					func() { m.copyText(code) })
			})
			url := login.URL
			if url == "" {
				url = "https://github.com/login/device"
			}
			openURLButton(app, "github-open-url",
				func() string { return fill("connectors.githubOpenUrl", "url", url) }, url)
			secondaryButton(app, "github-cancel", func() string { return i18n.T("connectors.cancel") }, disabled, m.githubCancel)
		})
	}
}

func githubCard(app *state.App, m *model, flash bool, example ui.Element) ui.Element {
	v := m.Github.Peek()
	status := v.Probe.Status
	return card(app, flash, func() {
		signedIn := githubSignedIn(status)
		cardHead(app, "brand-github", "GitHub", i18n.T("connectors.githubDescription"), func() {
			if !signedIn {
				return
			}
			moreMenu(app, "github-more", func() string {
				return fill("connectors.moreFor", "name", "GitHub")
			}, func() []menuAction {
				cur := m.Github.Peek()
				return []menuAction{
					{Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: cur.Busy, Run: func() {
						m.updateGithub(func(g *ghView) { g.Confirming = true; g.Error = "" })
					}},
				}
			})
		})
		if !signedIn {
			example
		}
		text, tone := githubStatusLine(v.Probe, v.Loaded)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			statePill(app, text, tone)
			if v.Busy {
				noteText(app, i18n.T("connectors.refreshing"))
			}
			if v.Loaded && v.Probe.Message != "" && v.Probe.Status == nil {
				noteText(app, v.Probe.Message)
			}
		})
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				errorLine(app, v.Err)
				secondaryButton(app, "github-retry", func() string { return i18n.T("connectors.retry") }, nil, m.loadGithub)
			})
		}
		if detail := githubDetailLine(v.Probe.Status); detail != "" {
			noteText(app, detail)
		}
		if v.Error != "" {
			errorLine(app, v.Error)
		}
		if status != nil && !githubSignedIn(status) && status.Login != nil {
			githubDeviceFlow(app, m, v)
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			if !githubSignedIn(status) && status != nil && !loginBusy(status) {
				disabled := func() bool { return v.Busy }
				primaryButton(app, "github-connect", func() string { return i18n.T("connectors.githubConnect") }, disabled, m.githubLogin)
				noteText(app, i18n.T("connectors.githubUses"))
			}
			secondaryButton(app, "github-check", func() string { return i18n.T("connectors.githubReload") }, nil, m.loadGithub)
		})
		if v.Confirming {
			confirmBlock(app, "github-logout", i18n.T("connectors.githubDisconnectBody"),
				i18n.T("connectors.githubLogout"), v.Busy,
				m.githubLogout, func() { m.updateGithub(func(g *ghView) { g.Confirming = false }) })
		}
		ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
			noteText(app, i18n.T("connectors.tipMachines"))
			linkButton(app, "github-tip-machines", func() string { return i18n.T("connectors.tipMachinesGo") }, nil, func() {
				m.selectConnector("machines")
			})
		})
	})
}
