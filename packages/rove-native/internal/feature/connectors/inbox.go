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

func inboxCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Inbox.Peek()
	return card(app, flash, func() {
		cardHead(app, "inbox", i18n.T("connectors.inboxTitle"), i18n.T("connectors.inboxNote"))
		if v.Loaded && v.Err == "" && len(v.Status.Tokens) == 0 {
			example()
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool { return v.Busy }
			kit.Button(app, kit.ButtonProps{Key: "inbox-new", Label: func() string { return i18n.T("connectors.inboxNew") }, Tone: kit.Primary, Disabled: disabled, OnClick: m.inboxNewOpen})
			kit.Button(app, kit.ButtonProps{Key: "inbox-rotate", Label: func() string { return i18n.T("connectors.inboxRotate") }, Disabled: disabled, OnClick: func() {
				m.updateInbox(func(in *inboxView) { in.Confirm = "rotate"; in.Error = "" })
			}})
			if v.Busy {
				kit.Note(app, i18n.T("connectors.refreshing"))
			}
		})
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				kit.ErrorLine(app, v.Err)
				kit.Button(app, kit.ButtonProps{Key: "inbox-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadInbox})
			})
		}
		if !v.Loaded && v.Err == "" {
			kit.Note(app, i18n.T("connectors.loading"))
		}
		if v.Notice != "" {
			kit.SuccessLine(app, v.Notice)
		}
		if v.Loaded && v.Err == "" {
			inboxStatusBody(app, m, v)
		}
		if v.Error != "" {
			kit.ErrorLine(app, v.Error)
		}
	})
}

func inboxSecretRow(app *state.App, m *model, labelKey, key, value string) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
		ui.Text(i18n.T(labelKey)).Style(
			s.Width(100), s.NoShrink(true), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
			kit.Code(app, value)
		})
		copyButton(m, "inbox-copy:"+key, i18n.T("connectors.inboxCopy"), value)
	})
}

func inboxSecretPanel(app *state.App, m *model, created *inboxCreated) {
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(14), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Warning }),
	).Children(func() {
		kit.Body(app, fill("connectors.inboxCreatedTitle", "name", created.Name))
		kit.WarningLine(app, i18n.T("connectors.inboxCreatedNote"))
		inboxSecretRow(app, m, "connectors.inboxAddress", "url", created.URL)
		inboxSecretRow(app, m, "connectors.inboxKey", "recipient", created.Recipient)
		inboxSecretRow(app, m, "connectors.inboxToken", "token", created.Token)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "inbox-secret-done", Label: func() string { return i18n.T("connectors.inboxDone") }, OnClick: m.inboxSecretClose})
		})
	})
}

func inboxHookPanel(app *state.App, m *model, made *webhookMade) {
	mode := "json"
	if made.Webhook != nil && made.Webhook.Mode != "" {
		mode = made.Webhook.Mode
	}
	noteKey := "connectors.hookMadeJson"
	howKey := "connectors.hookHowJson"
	if mode == "github" {
		noteKey = "connectors.hookMadeGithub"
		howKey = "connectors.hookHowGithub"
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(14), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Warning }),
	).Children(func() {
		kit.Body(app, fill("connectors.hookMadeTitle", "name", made.Name))
		kit.WarningLine(app, i18n.T(noteKey))
		inboxSecretRow(app, m, "connectors.hookUrl", "hook-url", made.WebhookURL)
		if made.WebhookSecret != "" {
			inboxSecretRow(app, m, "connectors.hookSecret", "hook-secret", made.WebhookSecret)
		}
		kit.Note(app, i18n.T(howKey))
		kit.Note(app, i18n.T("connectors.hookLimits"))
		kit.Button(app, kit.ButtonProps{Key: "inbox-hook-secret-done", Label: func() string { return i18n.T("connectors.inboxDone") }, OnClick: m.inboxHookMadeClose})
	})
}

func inboxStatusBody(app *state.App, m *model, v inboxView) {
	status := v.Status
	if v.Confirm == "rotate" {
		confirmBlock(app, "inbox-rotate-confirm", i18n.T("connectors.inboxRotateBody"),
			i18n.T("connectors.inboxRotate"), v.Busy, m.inboxRotate,
			func() { m.updateInbox(func(in *inboxView) { in.Confirm = "" }) })
	}
	if status.Address != nil {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(12, 14), s.Gap(6), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			keyValue(app, i18n.T("connectors.inboxAddress"), status.Address.URL, false)
			keyValue(app, i18n.T("connectors.inboxKey"), status.Address.Recipient, false)
			ui.Row().Style(s.Gap(8)).Children(func() {
				copyButton(m, "inbox-copy-address", i18n.T("connectors.copyAddress"), status.Address.URL)
				copyButton(m, "inbox-copy-key", i18n.T("connectors.copyKey"), status.Address.Recipient)
			})
		})
	} else {
		kit.Note(app, i18n.T("connectors.inboxNone"))
	}
	for i, token := range status.Tokens {
		if i > 0 {
			divider(app)
		}
		inboxTokenBlock(app, m, v, token)
	}
}

func inboxTokenBlock(app *state.App, m *model, v inboxView, token inboxToken) {
	sz := kit.Type(app)
	name := token.Name
	if name == "" {
		name = token.ID
	}
	ui.Column().Style(s.Width(s.Fill), s.Padding(10, 0), s.Gap(8)).Children(func() {
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(name).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if target := tokenTarget(token); target != "" {
				kit.Pill(app, target, "muted")
			}
			if token.Pending || token.NoToken {
				kit.Pill(app, i18n.T("connectors.inboxPending"), "warning")
			}
			kit.LinkOff(app, "inbox-edit:"+token.ID, func() string { return i18n.T("connectors.edit") },
				func() bool { return v.Busy }, func() { m.inboxEditOpen(token) })
			kit.MoreMenu(app, "inbox-more:"+token.ID, func() string {
				return fill("connectors.moreFor", "name", name)
			}, func() []kit.MenuAction {
				cur, ok := m.inboxToken(token.ID)
				if !ok {
					return nil
				}
				busy := m.Inbox.Peek().Busy
				actions := make([]kit.MenuAction, 0, 2)
				if !cur.Agent && cur.RoutineID == nil {
					actions = append(actions, kit.MenuAction{Label: i18n.T("connectors.inboxChange"), Disabled: busy, Run: func() {
						m.inboxBindOpen(cur)
					}})
				}
				actions = append(actions, kit.MenuAction{Label: i18n.T("connectors.inboxRevoke"), Danger: true, Disabled: busy, Run: func() {
					m.updateInbox(func(in *inboxView) { in.Confirm = "revoke:" + cur.ID; in.Error = "" })
				}})
				return actions
			})
		})
		kit.Note(app, inboxLimitsText(token))
		kit.Note(app, inboxLastUsedText(token))
		if len(token.Recent) > 0 {
			recentList := token.Recent
			if len(recentList) > 5 {
				recentList = recentList[:5]
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				for _, recent := range recentList {
					tone := "success"
					if !recent.Accepted {
						tone = "error"
					}
					ui.Row().Style(s.Gap(8), s.Wrap(true), s.Align(s.Center)).Children(func() {
						kit.Fine(app, shortWhen(recent.At))
						ui.Text(recentLabel(recent)).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
							s.TextColor(func() s.Color {
								p := app.Palette.Get()
								if tone == "error" {
									return p.Error
								}
								return p.Success
							}),
						)
					})
				}
			})
		}
		if token.TaskID != nil && *token.TaskID != "" {
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				kit.Note(app, i18n.T("connectors.inboxAgent"))
				taskID := *token.TaskID
				kit.LinkOff(app, "inbox-open:"+token.ID, func() string { return i18n.T("connectors.chatOpen") }, nil, func() {
					app.Select(taskID)
				})
			})
		} else if token.RoutineID == nil {
			kit.Fine(app, i18n.T("connectors.inboxNoSession"))
		}
		busy := v.Busy
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool { return busy }
			issueLabel := i18n.T("connectors.inboxReissue")
			if token.Pending || token.NoToken {
				issueLabel = i18n.T("connectors.inboxIssue")
			}
			kit.LinkOff(app, "inbox-issue:"+token.ID, func() string { return issueLabel }, disabled, func() {
				if token.Pending || token.NoToken {
					m.inboxIssue(token.ID)
					return
				}
				m.updateInbox(func(in *inboxView) { in.Confirm = "issue:" + token.ID; in.Error = "" })
			})
		})
		if v.Confirm == "issue:"+token.ID {
			confirmBlock(app, "inbox-issue-confirm:"+token.ID, i18n.T("connectors.inboxReissueBody"),
				i18n.T("connectors.inboxReissue"), busy, func() { m.inboxIssue(token.ID) },
				func() { m.updateInbox(func(in *inboxView) { in.Confirm = "" }) })
		}
		if v.Confirm == "revoke:"+token.ID {
			confirmBlock(app, "inbox-revoke-confirm:"+token.ID, fill("connectors.inboxRevokeBody", "name", name),
				i18n.T("connectors.inboxRevoke"), busy, func() { m.inboxRevoke(token.ID) },
				func() { m.updateInbox(func(in *inboxView) { in.Confirm = "" }) })
		}
		inboxWebhookBlock(app, m, v, token)
		kit.Fine(app, token.ID)
	})
}

func inboxWebhookBlock(app *state.App, m *model, v inboxView, token inboxToken) {
	sz := kit.Type(app)
	busy := v.Busy
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		if token.Webhook != nil {
			mode := token.Webhook.Mode
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(i18n.T("connectors.hookTitle")).Style(
					s.FontSize(sz.Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				kit.Pill(app, i18n.T("connectors.hookState."+mode), "success")
				disabled := func() bool { return busy }
				kit.LinkOff(app, "inbox-hook-rotate:"+token.ID, func() string { return i18n.T("connectors.hookRotate") }, disabled, func() {
					m.updateInbox(func(in *inboxView) { in.Confirm = "hook-rotate:" + token.ID; in.Error = "" })
				})
				kit.LinkOff(app, "inbox-hook-off:"+token.ID, func() string { return i18n.T("connectors.hookOff") }, disabled, func() {
					m.updateInbox(func(in *inboxView) { in.Confirm = "hook-off:" + token.ID; in.Error = "" })
				})
			})
			if v.Confirm == "hook-rotate:"+token.ID {
				confirmBlock(app, "inbox-hook-rotate-confirm:"+token.ID, i18n.T("connectors.hookRotateBody"),
					i18n.T("connectors.hookRotate"), busy, func() { m.inboxHook(token.ID, "rotate", "") },
					func() { m.updateInbox(func(in *inboxView) { in.Confirm = "" }) })
			}
			if v.Confirm == "hook-off:"+token.ID {
				confirmBlock(app, "inbox-hook-off-confirm:"+token.ID, i18n.T("connectors.hookOffBody"),
					i18n.T("connectors.hookOff"), busy, func() { m.inboxHook(token.ID, "off", "") },
					func() { m.updateInbox(func(in *inboxView) { in.Confirm = "" }) })
			}
			return
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(i18n.T("connectors.hookTitle")).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			kit.Pill(app, i18n.T("connectors.hookState.off"), "muted")
			kit.Button(app, kit.ButtonProps{Key: "inbox-hook-on:" + token.ID, Label: func() string { return i18n.T("connectors.hookOn") }, Tone: kit.Primary, Disabled: func() bool { return busy }, OnClick: func() {
				m.inboxHookOpen(token)
			}})
		})
	})
}

func tokenTarget(token inboxToken) string {
	if token.Bot != nil {
		if !token.Bot.Ready {
			return i18n.T("connectors.inboxBotGone")
		}
		name := token.Bot.Name
		if name == "" {
			name = token.Bot.ID
		}
		return fill("connectors.inboxToBot", "name", name)
	}
	if token.RoutineID != nil {
		if token.RoutineName == nil || *token.RoutineName == "" {
			return i18n.T("connectors.inboxMissingRoutine")
		}
		return fill("connectors.inboxStartsRoutine", "name", *token.RoutineName)
	}
	if token.Agent {
		return i18n.T("connectors.inboxStartsAgent")
	}
	return i18n.T("connectors.inboxKeeps")
}

func inboxLimitsText(token inboxToken) string {
	parts := []string{
		fill("connectors.inboxRateValue", "rate", rateText(token.Rate), "burst", strconv.Itoa(token.Burst)),
	}
	if token.Daily != nil {
		parts = append(parts, fill("connectors.inboxDaily", "daily", strconv.Itoa(*token.Daily)))
	}
	if token.ExpiresAt != nil && *token.ExpiresAt != "" {
		parts = append(parts, fill("connectors.inboxExpires", "date", dateOnly(*token.ExpiresAt)))
	}
	return strings.Join(parts, " · ")
}

func inboxLastUsedText(token inboxToken) string {
	used := i18n.T("connectors.inboxNever")
	if token.LastUsedAt != nil && *token.LastUsedAt != "" {
		used = shortWhen(*token.LastUsedAt)
	}
	return i18n.T("connectors.inboxLastUsed") + ": " + used + " · " + i18n.T("connectors.inboxDay") + ": " +
		fill("connectors.inboxDayValue", "accepted", strconv.Itoa(token.Last24h.Accepted), "rejected", strconv.Itoa(token.Last24h.Rejected))
}

func recentLabel(d inboxRecent) string {
	if !d.Accepted {
		return fill("connectors.inboxRefused", "reason", d.Reason)
	}
	switch d.Reason {
	case "sent_to_bot":
		return i18n.T("connectors.inboxSentToBot")
	case "handing_off":
		return i18n.T("connectors.inboxHandingOff")
	}
	return i18n.T("connectors.inboxAccepted")
}

func dateOnly(raw string) string {
	if len(raw) >= 10 {
		return raw[:10]
	}
	return raw
}
