package connectors

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func inboxCard(app *state.App, m *model, flash bool) ui.Element {
	v := m.Inbox.Peek()
	return card(app, flash, func() {
		cardHead(app, "inbox", i18n.T("connectors.inboxTitle"), i18n.T("connectors.inboxNote"))
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool { return v.Busy }
			primaryButton(app, "inbox-new", func() string { return i18n.T("connectors.inboxNew") }, disabled, func() {
				m.InboxNewOpen.Set(!m.InboxNewOpen.Peek())
				m.InboxSecret.Set(nil)
			})
			secondaryButton(app, "inbox-rotate", func() string { return i18n.T("connectors.inboxRotate") }, disabled, func() {
				m.updateInbox(func(in *inboxView) { in.Confirm = "rotate"; in.Error = "" })
			})
			if v.Busy {
				noteText(app, i18n.T("connectors.refreshing"))
			}
		})
		if m.InboxNewOpen.Get() {
			inboxNewForm(app, m, v)
		}
		if secret := m.InboxSecret.Get(); secret != nil {
			inboxSecretPanel(app, m, secret)
		}
		if hook := m.InboxHookMade.Get(); hook != nil {
			inboxHookPanel(app, m, hook)
		}
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				errorLine(app, v.Err)
				secondaryButton(app, "inbox-retry", func() string { return i18n.T("connectors.retry") }, nil, m.loadInbox)
			})
		}
		if !v.Loaded && v.Err == "" {
			noteText(app, i18n.T("connectors.loading"))
		}
		if v.Notice != "" {
			successLine(app, v.Notice)
		}
		if v.Loaded && v.Err == "" {
			inboxStatusBody(app, m, v)
		}
		if v.Error != "" {
			errorLine(app, v.Error)
		}
	})
}

func inboxNewForm(app *state.App, m *model, v inboxView) {
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		input := ui.TextInput(m.InboxNewName)
		input.Placeholder(func() string { return i18n.T("connectors.inboxNewPlaceholder") })
		input.Label(func() string { return i18n.T("connectors.inboxNewName") })
		input.Key("inbox-new-name")
		input.OnSubmit(m.inboxCreate)
		input.Style(s.Of(textInputStyle(app), s.Width(s.Fill)))
		agent := m.InboxNewAgent.Get()
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			choiceButton(app, "inbox-new-keeps", i18n.T("connectors.inboxNewKeeps"), !agent, v.Busy, func() {
				m.InboxNewAgent.Set(false)
			})
			choiceButton(app, "inbox-new-agent", i18n.T("connectors.inboxNewAgent"), agent, v.Busy, func() {
				m.InboxNewAgent.Set(true)
			})
		})
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool {
				return v.Busy || strings.TrimSpace(m.InboxNewName.Get()) == ""
			}
			primaryButton(app, "inbox-create", func() string { return i18n.T("connectors.inboxCreate") }, disabled, m.inboxCreate)
			secondaryButton(app, "inbox-new-cancel", func() string { return i18n.T("connectors.cancel") }, nil, func() {
				m.InboxNewOpen.Set(false)
				m.InboxNewName.Set("")
			})
		})
	})
}

func inboxSecretRow(app *state.App, m *model, labelKey, key, value string) {
	sz := typeScale(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Start)).Children(func() {
		ui.Text(i18n.T(labelKey)).Style(
			s.Width(100), s.NoShrink(true), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
			monoText(app, value)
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
		bodyText(app, fill("connectors.inboxCreatedTitle", "name", created.Name))
		warningLine(app, i18n.T("connectors.inboxCreatedNote"))
		inboxSecretRow(app, m, "connectors.inboxAddress", "url", created.URL)
		inboxSecretRow(app, m, "connectors.inboxKey", "recipient", created.Recipient)
		inboxSecretRow(app, m, "connectors.inboxToken", "token", created.Token)
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			secondaryButton(app, "inbox-secret-done", func() string { return i18n.T("connectors.inboxDone") }, nil, func() {
				m.InboxSecret.Set(nil)
			})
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
		bodyText(app, fill("connectors.hookMadeTitle", "name", made.Name))
		warningLine(app, i18n.T(noteKey))
		inboxSecretRow(app, m, "connectors.hookUrl", "hook-url", made.WebhookURL)
		if made.WebhookSecret != "" {
			inboxSecretRow(app, m, "connectors.hookSecret", "hook-secret", made.WebhookSecret)
		}
		noteText(app, i18n.T(howKey))
		noteText(app, i18n.T("connectors.hookLimits"))
		secondaryButton(app, "inbox-hook-secret-done", func() string { return i18n.T("connectors.inboxDone") }, nil, func() {
			m.InboxHookMade.Set(nil)
		})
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
		noteText(app, i18n.T("connectors.inboxNone"))
	}
	for i, token := range status.Tokens {
		if i > 0 {
			divider(app)
		}
		inboxTokenBlock(app, m, v, token)
	}
}

func inboxTokenBlock(app *state.App, m *model, v inboxView, token inboxToken) {
	sz := typeScale(app)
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
				statePill(app, target, "muted")
			}
			if token.Pending || token.NoToken {
				statePill(app, i18n.T("connectors.inboxPending"), "warning")
			}
		})
		noteText(app, inboxLimitsText(token))
		noteText(app, inboxLastUsedText(token))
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
						subtleText(app, shortWhen(recent.At))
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
				noteText(app, i18n.T("connectors.inboxAgent"))
				taskID := *token.TaskID
				linkButton(app, "inbox-open:"+token.ID, func() string { return i18n.T("connectors.chatOpen") }, nil, func() {
					app.Select(taskID)
				})
			})
		} else if token.RoutineID == nil {
			subtleText(app, i18n.T("connectors.inboxNoSession"))
		}
		busy := v.Busy
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool { return busy }
			issueLabel := i18n.T("connectors.inboxReissue")
			if token.Pending || token.NoToken {
				issueLabel = i18n.T("connectors.inboxIssue")
			}
			linkButton(app, "inbox-issue:"+token.ID, func() string { return issueLabel }, disabled, func() {
				if token.Pending || token.NoToken {
					m.inboxIssue(token.ID)
					return
				}
				m.updateInbox(func(in *inboxView) { in.Confirm = "issue:" + token.ID; in.Error = "" })
			})
			linkButton(app, "inbox-revoke:"+token.ID, func() string { return i18n.T("connectors.inboxRevoke") }, disabled, func() {
				m.updateInbox(func(in *inboxView) { in.Confirm = "revoke:" + token.ID; in.Error = "" })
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
		subtleText(app, token.ID)
	})
}

func inboxWebhookBlock(app *state.App, m *model, v inboxView, token inboxToken) {
	sz := typeScale(app)
	busy := v.Busy
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		if token.Webhook != nil {
			mode := token.Webhook.Mode
			ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(i18n.T("connectors.hookTitle")).Style(
					s.FontSize(sz.Meta), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				statePill(app, i18n.T("connectors.hookState."+mode), "success")
				disabled := func() bool { return busy }
				linkButton(app, "inbox-hook-rotate:"+token.ID, func() string { return i18n.T("connectors.hookRotate") }, disabled, func() {
					m.updateInbox(func(in *inboxView) { in.Confirm = "hook-rotate:" + token.ID; in.Error = "" })
				})
				linkButton(app, "inbox-hook-off:"+token.ID, func() string { return i18n.T("connectors.hookOff") }, disabled, func() {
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
		mode := m.InboxHookMode.Get()
		if mode != "json" && mode != "github" {
			mode = "github"
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(i18n.T("connectors.hookTitle")).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			statePill(app, i18n.T("connectors.hookState.off"), "muted")
			choiceButton(app, "inbox-hook-mode-json:"+token.ID, i18n.T("connectors.hookMode.json"), mode == "json", busy, func() {
				m.InboxHookMode.Set("json")
			})
			choiceButton(app, "inbox-hook-mode-github:"+token.ID, i18n.T("connectors.hookMode.github"), mode == "github", busy, func() {
				m.InboxHookMode.Set("github")
			})
			primaryButton(app, "inbox-hook-on:"+token.ID, func() string { return i18n.T("connectors.hookOn") },
				func() bool { return busy }, func() {
					m.inboxHook(token.ID, "on", mode)
				})
		})
		noteText(app, i18n.T("connectors.hookModeNote."+mode))
		if token.Agent && token.RoutineID == nil && token.Bot == nil {
			warningLine(app, i18n.T("connectors.hookNeverAgent"))
		}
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
