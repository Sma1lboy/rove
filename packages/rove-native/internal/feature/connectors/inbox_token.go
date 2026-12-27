package connectors

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func inboxTokenCard(app *state.App, m *model, v inboxView, token inboxToken) {
	sz := kit.Type(app)
	name := token.Name
	if name == "" {
		name = token.ID
	}
	shared := 0
	for _, other := range v.Status.Tokens {
		if other.Name == token.Name {
			shared++
		}
	}
	busy := v.Busy
	empty := token.Pending || token.NoToken
	ui.Column().Style(cardStyle(app, false), s.Gap(8)).Key("inbox-token:" + token.ID).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			inboxMark(app, m, token.Icon, 22)
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(name).Style(
						s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true), s.MinWidth(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					if shared > 1 {
						inboxText(app, token.ID, kit.Muted).Style(s.Font(theme.MonoFont), s.MaxWidth(s.Percent(50)), s.SingleLine(true))
					}
					edit := func() string { return fill("connectors.inboxEdit", "name", name) }
					kit.IconButton(app, kit.IconButtonProps{Key: "inbox-edit:" + token.ID, Icon: "edit", IconSize: 14, Label: edit, OnClick: func() {
						m.inboxEditOpen(token)
					}})
				})
				kit.Note(app, tokenTarget(token))
			})
			kit.MoreMenu(app, "inbox-more:"+token.ID, func() string {
				return fill("connectors.moreFor", "name", name)
			}, func() []kit.MenuAction {
				cur, ok := m.inboxToken(token.ID)
				if !ok {
					return nil
				}
				menuBusy := m.Inbox.Peek().Busy
				actions := make([]kit.MenuAction, 0, 2)
				if !cur.Agent && cur.RoutineID == nil {
					actions = append(actions, kit.MenuAction{Label: i18n.T("connectors.inboxChange"), Disabled: menuBusy, Run: func() {
						m.inboxBindOpen(cur)
					}})
				}
				return append(actions, kit.MenuAction{Label: i18n.T("connectors.inboxRevoke"), Danger: true, Disabled: menuBusy, Run: func() {
					m.updateInbox(func(in *inboxView) { in.Confirm = "revoke:" + cur.ID })
				}})
			})
		})
		inboxFacts(app, func() {
			if token.RoutineID == nil {
				inboxFact(app, i18n.T("connectors.inboxAgent"), func() {
					chat := ""
					switch {
					case token.Bot != nil:
						chat = token.Bot.TaskID
					case token.TaskID != nil:
						chat = *token.TaskID
					}
					if chat == "" {
						inboxText(app, i18n.T("connectors.inboxNoSession"), kit.Muted)
						return
					}
					inboxLink(app, "inbox-open:"+token.ID, i18n.T("connectors.chatOpen"), false, func() { app.Select(chat) })
				})
			}
			inboxFact(app, i18n.T("connectors.inboxToken"), func() {
				if empty {
					inboxText(app, i18n.T("connectors.inboxPending"), kit.Muted)
				}
				label := "connectors.inboxReissue"
				if empty {
					label = "connectors.inboxIssue"
				}
				inboxLink(app, "inbox-issue:"+token.ID, i18n.T(label), busy, func() {
					if empty {
						m.inboxIssue(token.ID)
						return
					}
					m.updateInbox(func(in *inboxView) { in.Confirm = "issue:" + token.ID })
				})
			})
			inboxFact(app, i18n.T("connectors.hookTitle"), func() { inboxWebhookControls(app, m, v, token) })
			inboxFact(app, i18n.T("connectors.inboxRate"), func() {
				inboxText(app, inboxLimitsText(token), kit.Ink)
			})
			inboxFact(app, i18n.T("connectors.inboxLastUsed"), func() {
				if token.LastUsedAt == nil || *token.LastUsedAt == "" {
					inboxText(app, i18n.T("connectors.inboxNever"), kit.Ink)
					return
				}
				inboxText(app, inboxWhen(*token.LastUsedAt, false), kit.Ink).Tooltip(inboxWhen(*token.LastUsedAt, true))
			})
			inboxFact(app, i18n.T("connectors.inboxDay"), func() {
				inboxText(app, fill("connectors.inboxDayValue", "accepted", strconv.Itoa(token.Last24h.Accepted), "rejected", strconv.Itoa(token.Last24h.Rejected)), kit.Ink)
			})
			if len(token.Recent) > 0 {
				inboxFact(app, i18n.T("connectors.inboxRecent"), func() { inboxRecentList(app, token.Recent) })
			}
			inboxFact(app, i18n.T("connectors.inboxId"), func() {
				inboxText(app, token.ID, func(p theme.Palette) s.Color { return p.Subtle }).Style(s.Font(theme.MonoFont)).Selectable()
			})
		})
		if v.Confirm == "issue:"+token.ID {
			confirmBlock(app, "inbox-issue-confirm:"+token.ID, i18n.T("connectors.inboxReissueBody"),
				i18n.T("connectors.inboxReissue"), busy, func() { m.inboxIssue(token.ID) }, m.inboxCancelConfirm)
		}
		if v.Confirm == "revoke:"+token.ID {
			confirmBlock(app, "inbox-revoke-confirm:"+token.ID, fill("connectors.inboxRevokeBody", "name", name),
				i18n.T("connectors.inboxRevoke"), busy, func() { m.inboxRevoke(token.ID) }, m.inboxCancelConfirm)
		}
	})
}

func inboxRecentList(app *state.App, recent []inboxRecent) {
	if len(recent) > 5 {
		recent = recent[:5]
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		for _, d := range recent {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
				inboxText(app, inboxWhen(d.At, false), func(p theme.Palette) s.Color { return p.Subtle }).
					Style(s.Width(98), s.NoShrink(true)).Tooltip(inboxWhen(d.At, true))
				inboxText(app, recentLabel(d), func(p theme.Palette) s.Color {
					if d.Accepted {
						return p.DiffAdded
					}
					return p.DiffRemoved
				}).Style(s.Grow(1))
			})
		}
	})
}

func inboxWebhookControls(app *state.App, m *model, v inboxView, token inboxToken) {
	busy := func() bool { return v.Busy }
	hook := token.Webhook
	mode := "off"
	if hook != nil {
		mode = hook.Mode
	}
	color := kit.Muted
	if hook != nil {
		color = kit.Ink
	}
	inboxText(app, i18n.T("connectors.hookState."+mode), color)
	button := func(key, label string, onClick func()) {
		kit.Button(app, kit.ButtonProps{Key: key + ":" + token.ID, Label: kit.Fixed(label), Disabled: busy, OnClick: onClick})
	}
	if hook == nil {
		button("inbox-hook-on", i18n.T("connectors.hookOn"), func() { m.inboxHookOpen(token) })
		return
	}
	button("inbox-hook-rotate", i18n.T("connectors.hookRotate"), func() {
		m.updateInbox(func(in *inboxView) { in.Confirm = "hook-rotate:" + token.ID })
	})
	button("inbox-hook-off", i18n.T("connectors.hookOff"), func() {
		m.updateInbox(func(in *inboxView) { in.Confirm = "hook-off:" + token.ID })
	})
	if token.Agent && token.RoutineID == nil && token.Bot == nil {
		kit.Note(app, i18n.T("connectors.hookNeverAgent")).Style(s.Width(s.Fill))
	}
	for _, op := range []struct{ id, body, action string }{
		{"rotate", "connectors.hookRotateBody", "connectors.hookRotate"},
		{"off", "connectors.hookOffBody", "connectors.hookOff"},
	} {
		if v.Confirm == "hook-"+op.id+":"+token.ID {
			confirmBlock(app, "inbox-hook-"+op.id+"-confirm:"+token.ID, i18n.T(op.body),
				i18n.T(op.action), v.Busy, func() { m.inboxHook(token.ID, op.id, "") }, m.inboxCancelConfirm)
		}
	}
}

func inboxLimitsText(token inboxToken) string {
	parts := []string{
		fill("connectors.inboxRateValue", "rate", rateText(token.Rate), "burst", strconv.Itoa(token.Burst)),
	}
	if token.Daily != nil && *token.Daily != 0 {
		parts = append(parts, fill("connectors.inboxDaily", "daily", strconv.Itoa(*token.Daily)))
	}
	if token.ExpiresAt != nil && *token.ExpiresAt != "" {
		parts = append(parts, fill("connectors.inboxExpires", "date", inboxWhen(*token.ExpiresAt, true)))
	}
	return strings.Join(parts, " · ")
}
