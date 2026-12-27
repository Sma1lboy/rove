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
	source := ""
	if status.Key != nil {
		source = *status.Key
	}
	hasKey := source != ""
	badge := ""
	if hasKey {
		badge = i18n.T("connectors.e2bFrom." + source)
	}
	return card(app, flash, func() {
		cardHeadBadge(app, "cloud-computing", i18n.T("connectors.e2bTitle"), badge, i18n.T("connectors.e2bHint"), func() {
			if !hasKey || (status.Github == nil && source != "saved") {
				return
			}
			kit.MoreMenu(app, "e2b-more", func() string {
				return fill("connectors.moreFor", "name", i18n.T("connectors.e2bTitle"))
			}, func() []kit.MenuAction {
				cur := m.E2B.Peek()
				actions := make([]kit.MenuAction, 0, 2)
				if cur.Status.Github != nil {
					on := *cur.Status.Github
					label := i18n.T("connectors.e2bGithubAllow")
					if on {
						label = i18n.T("connectors.e2bGithubStop")
					}
					actions = append(actions, kit.MenuAction{Label: label, Disabled: cur.Busy, Run: func() {
						m.e2bGithub(!on)
					}})
				}
				if source == "saved" {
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
		if !v.Have {
			pending(app, v.Err, "e2b-retry", m.loadE2B)
		} else if !hasKey {
			e2bKeyForm(app, m, v.Busy)
		}
		if v.Confirming && source == "saved" {
			confirmBlock(app, "e2b-disconnect-confirm", i18n.T("connectors.e2bDisconnectBody"),
				i18n.T("connectors.disconnect"), v.Busy,
				m.e2bDisconnect, func() { m.updateE2B(func(e *e2bView) { e.Confirming = false }) })
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
		if !hasKey {
			return
		}
		if status.Github != nil {
			text := i18n.T("connectors.e2bGithubOff")
			if *status.Github {
				text = i18n.T("connectors.e2bGithubOn")
			}
			kit.Note(app, text)
			return
		}
		ui.Column().Style(inlineBox(app)).Children(func() {
			kit.Note(app, i18n.T("connectors.e2bGithubAsk"))
			kit.Actions(func() {
				disabled := func() bool { return v.Busy }
				kit.Button(app, kit.ButtonProps{Key: "e2b-github-allow", Label: func() string { return i18n.T("connectors.e2bGithubAllow") }, Disabled: disabled, OnClick: func() { m.e2bGithub(true) }})
				kit.Button(app, kit.ButtonProps{Key: "e2b-github-deny", Label: func() string { return i18n.T("connectors.e2bGithubDeny") }, Tone: kit.Primary, Disabled: disabled, OnClick: func() { m.e2bGithub(false) }})
			})
		})
	})
}

func e2bKeyForm(app *state.App, m *model, busy bool) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		input := ui.TextInput(m.E2BKey)
		input.Password(true)
		input.Placeholder(func() string { return i18n.T("connectors.e2bKeyField") })
		input.Label(func() string { return i18n.T("connectors.e2bKeyField") })
		input.ReadOnly(func() bool { return busy })
		input.OnSubmit(m.e2bConnect)
		input.Key("e2b-key")
		input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(0)))
		kit.Button(app, kit.ButtonProps{Key: "e2b-connect", Tone: kit.Primary, Height: 32, OnClick: m.e2bConnect,
			Disabled: func() bool { return busy || strings.TrimSpace(m.E2BKey.Get()) == "" },
			Label: func() string {
				if busy {
					return i18n.T("connectors.e2bChecking")
				}
				return i18n.T("connectors.e2bConnect")
			}})
	})
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(4), s.Align(s.Center)).Children(func() {
		kit.Note(app, i18n.T("connectors.e2bGetKey"))
		kit.Link(app, "e2b-dashboard", kit.Fixed("e2b.dev"), func() {
			if c := ui.Current(); c != nil {
				c.OpenURL("https://e2b.dev/dashboard?tab=keys")
			}
		})
	})
}
