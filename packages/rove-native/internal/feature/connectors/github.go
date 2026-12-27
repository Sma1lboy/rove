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

// deviceFlow is the panel of a GitHub device sign-in, on this machine or another.
func deviceFlow(app *state.App, m *model, key string, login *githubLogin, disabled func() bool, cancel func()) {
	sz := kit.Type(app)
	text := func(value string) {
		ui.Text(value).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	quiet := func(label string) {
		ui.Box().Style(s.Grow(1))
		kit.LinkOff(app, key+":cancel", func() string { return i18n.T(label) }, disabled, cancel).
			Style(s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center), s.Padding(8, 12), s.Radius(8),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		switch login.State {
		case "failed":
			text(fill("connectors.githubLoginFailed", "error", login.Error))
			quiet("connectors.githubDismiss")
		case "syncing":
			text(i18n.T("connectors.githubSyncing"))
		default:
			if code, url := login.Code, login.URL; code == "" {
				text(i18n.T("connectors.githubLoading"))
			} else {
				kit.CodeButton(app, key+":code", func() string { return i18n.T("connectors.githubCodeHint") }, code, true, func() {
					if m.ctx != nil {
						m.ctx.WriteClipboard(code)
						kit.Toast(m.ctx, "", i18n.Peek("connectors.githubCodeCopied"))
					}
				})
				kit.Link(app, key+":open", func() string { return i18n.T("connectors.githubOpenUrl") }, func() {
					if c := ui.Current(); c != nil && url != "" {
						c.OpenURL(url)
					}
				})
			}
			quiet("connectors.cancel")
		}
	})
}

func pendingBar(app *state.App, width, height float32) {
	ui.Box().Style(
		s.Width(width), s.Height(height), s.Radius(6), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	)
}

func githubCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Github.Peek()
	status := v.Probe.Status
	signedIn := githubSignedIn(status)
	return ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		card(app, flash, func() {
			badge := ""
			switch {
			case signedIn:
				badge = "@" + *status.Account
			case status == nil && v.Loaded:
				badge = markLabel(markOf(&v.Probe, "", ""), &v.Probe)
			}
			cardHeadBadge(app, "brand-github", "GitHub", badge, i18n.T("connectors.githubDescription"), func() {
				if !signedIn {
					return
				}
				kit.MoreMenu(app, "github-more", func() string {
					return fill("connectors.moreFor", "name", "GitHub")
				}, func() []kit.MenuAction {
					return []kit.MenuAction{{
						Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: m.Github.Peek().Busy,
						Run: func() { m.updateGithub(func(g *ghView) { g.Confirming = true }) },
					}}
				})
			})
			if !signedIn {
				example()
			}
			if !v.Loaded {
				pendingBar(app, 120, 28)
			}
			if !signedIn && status != nil && !loginBusy(status) {
				ui.Row().Style(s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
					kit.Button(app, kit.ButtonProps{Key: "github-connect", Label: func() string { return i18n.T("connectors.githubConnect") }, Tone: kit.Primary, Disabled: func() bool { return v.Busy }, OnClick: m.githubLogin})
					kit.Note(app, i18n.T("connectors.githubUses"))
				})
			}
			if v.Confirming {
				confirmBlock(app, "github-logout", i18n.T("connectors.githubDisconnectBody"),
					i18n.T("connectors.disconnect"), v.Busy,
					m.githubLogout, func() { m.updateGithub(func(g *ghView) { g.Confirming = false }) })
			}
			if !signedIn && status != nil && status.Login != nil {
				deviceFlow(app, m, "github-login", status.Login, func() bool { return v.Busy }, m.githubCancel)
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			markIcon(app, "device-desktop", 16)
			kit.Note(app, i18n.T("connectors.tipMachines"))
			kit.Link(app, "github-tip-machines", func() string { return i18n.T("connectors.tipMachinesGo") }, func() {
				m.selectConnector("machines")
			})
		})
	})
}
