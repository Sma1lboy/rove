package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func e2bCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.E2B.Peek()
	status := v.Status
	hasKey := status.Key != nil && *status.Key != ""
	return card(app, flash, func() {
		cardHead(app, "cloud-computing", i18n.T("connectors.e2bTitle"), i18n.T("connectors.e2bHint"), func() {
			if !hasKey {
				return
			}
			kit.MoreMenu(app, "e2b-more", func() string {
				return fill("connectors.moreFor", "name", i18n.T("connectors.e2bTitle"))
			}, func() []kit.MenuAction {
				cur := m.E2B.Peek()
				actions := make([]kit.MenuAction, 0, 2)
				if cur.Status.Key != nil && *cur.Status.Key != "" && cur.Status.Github != nil {
					on := *cur.Status.Github
					label := i18n.T("connectors.e2bGithubAllow")
					if on {
						label = i18n.T("connectors.e2bGithubStop")
					}
					actions = append(actions, kit.MenuAction{Label: label, Disabled: cur.Busy, Run: func() {
						m.e2bGithub(!on)
					}})
				}
				if cur.Status.Key != nil && *cur.Status.Key == "saved" {
					actions = append(actions, kit.MenuAction{Label: i18n.T("connectors.disconnect"), Danger: true, Disabled: cur.Busy, Run: func() {
						m.updateE2B(func(e *e2bView) { e.Confirming = true; e.Error = "" })
					}})
				}
				return actions
			})
		})
		if !hasKey {
			example()
		}
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, v.Err)
				kit.Button(app, kit.ButtonProps{Key: "e2b-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadE2B})
			})
		}
		if !v.Loaded && v.Err == "" {
			kit.Note(app, i18n.T("connectors.loading"))
		}
		if v.Loaded && v.Err == "" {
			if hasKey {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
					kit.Pill(app, fill("connectors.e2bFrom."+*status.Key), "success")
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
					input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(200)))
					disabled := func() bool {
						return v.Busy || strings.TrimSpace(m.E2BKey.Get()) == ""
					}
					label := func() string {
						if v.Busy {
							return i18n.T("connectors.e2bChecking")
						}
						return i18n.T("connectors.e2bConnect")
					}
					kit.Button(app, kit.ButtonProps{Key: "e2b-connect", Label: label, Tone: kit.Primary, Disabled: disabled, OnClick: m.e2bConnect})
				})
				kit.Note(app, i18n.T("connectors.e2bGetKey"))
				openURLButton(app, "e2b-dashboard", func() string { return i18n.T("connectors.e2bDashboard") },
					"https://e2b.dev/dashboard?tab=keys")
			} else {
				if status.Github == nil {
					kit.Body(app, i18n.T("connectors.e2bGithubAsk"))
					ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
						disabled := func() bool { return v.Busy }
						kit.Button(app, kit.ButtonProps{Key: "e2b-github-allow", Label: func() string { return i18n.T("connectors.e2bGithubAllow") }, Tone: kit.Primary, Disabled: disabled, OnClick: func() { m.e2bGithub(true) }})
						kit.Button(app, kit.ButtonProps{Key: "e2b-github-deny", Label: func() string { return i18n.T("connectors.e2bGithubDeny") }, Disabled: disabled, OnClick: func() { m.e2bGithub(false) }})
					})
				} else {
					on := *status.Github
					text := i18n.T("connectors.e2bGithubOff")
					if on {
						text = i18n.T("connectors.e2bGithubOn")
					}
					kit.Note(app, text)
				}
			}
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
		if v.Confirming {
			confirmBlock(app, "e2b-disconnect-confirm", i18n.T("connectors.e2bDisconnectBody"),
				i18n.T("connectors.disconnect"), v.Busy,
				m.e2bDisconnect, func() { m.updateE2B(func(e *e2bView) { e.Confirming = false }) })
		}
	})
}
