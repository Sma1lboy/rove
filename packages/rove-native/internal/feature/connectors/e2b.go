package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func e2bCard(app *state.App, m *model, flash bool) ui.Element {
	v := m.E2B.Peek()
	return card(app, flash, func() {
		cardHead(app, "cloud-computing", i18n.T("connectors.e2bTitle"), i18n.T("connectors.e2bHint"))
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				errorLine(app, v.Err)
				secondaryButton(app, "e2b-retry", func() string { return i18n.T("connectors.retry") }, nil, m.loadE2B)
			})
		}
		if !v.Loaded && v.Err == "" {
			noteText(app, i18n.T("connectors.loading"))
		}
		if v.Loaded && v.Err == "" {
			status := v.Status
			hasKey := status.Key != nil && *status.Key != ""
			if hasKey {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
					statePill(app, fill("connectors.e2bFrom."+*status.Key), "success")
				})
			}
			if !hasKey {
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					input := ui.TextInput(m.E2BKey)
					input.Password(true)
					input.Placeholder(func() string { return i18n.T("connectors.e2bKeyField") })
					input.Label(func() string { return i18n.T("connectors.e2bKeyField") })
					input.ReadOnly(func() bool { return v.Busy })
					input.OnSubmit(m.e2bConnect)
					input.Key("e2b-key")
					input.Style(s.Of(textInputStyle(app), s.Grow(1), s.MinWidth(200)))
					disabled := func() bool {
						return v.Busy || strings.TrimSpace(m.E2BKey.Get()) == ""
					}
					label := func() string {
						if v.Busy {
							return i18n.T("connectors.e2bChecking")
						}
						return i18n.T("connectors.e2bConnect")
					}
					primaryButton(app, "e2b-connect", label, disabled, m.e2bConnect)
				})
				noteText(app, i18n.T("connectors.e2bGetKey"))
				openURLButton(app, "e2b-dashboard", func() string { return i18n.T("connectors.e2bDashboard") },
					"https://e2b.dev/dashboard?tab=keys")
			} else {
				if status.Github == nil {
					bodyText(app, i18n.T("connectors.e2bGithubAsk"))
					ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
						disabled := func() bool { return v.Busy }
						primaryButton(app, "e2b-github-allow", func() string { return i18n.T("connectors.e2bGithubAllow") },
							disabled, func() { m.e2bGithub(true) })
						secondaryButton(app, "e2b-github-deny", func() string { return i18n.T("connectors.e2bGithubDeny") },
							disabled, func() { m.e2bGithub(false) })
					})
				} else {
					on := *status.Github
					text := i18n.T("connectors.e2bGithubOff")
					if on {
						text = i18n.T("connectors.e2bGithubOn")
					}
					noteText(app, text)
					ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
						disabled := func() bool { return v.Busy }
						if on {
							secondaryButton(app, "e2b-github-off", func() string { return i18n.T("connectors.e2bGithubStop") },
								disabled, func() { m.e2bGithub(false) })
						} else {
							secondaryButton(app, "e2b-github-on", func() string { return i18n.T("connectors.e2bGithubAllow") },
								disabled, func() { m.e2bGithub(true) })
						}
					})
				}
				if *status.Key == "saved" {
					disabled := func() bool { return v.Busy }
					ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
						dangerButton(app, "e2b-disconnect", func() string { return i18n.T("connectors.disconnect") }, disabled, func() {
							m.updateE2B(func(e *e2bView) { e.Confirming = true; e.Error = "" })
						})
					})
				}
			}
		}
		if v.Error != "" {
			errorLine(app, v.Error)
		}
		if v.Confirming {
			confirmBlock(app, "e2b-disconnect-confirm", i18n.T("connectors.e2bDisconnectBody"),
				i18n.T("connectors.disconnect"), v.Busy,
				m.e2bDisconnect, func() { m.updateE2B(func(e *e2bView) { e.Confirming = false }) })
		}
	})
}
