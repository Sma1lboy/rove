package connectors

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	inboxDialogWidth = 440
	inboxSecretWidth = 620
)

func inboxDialog(app *state.App, open *ui.Signal[bool], width float32, key string, title func() string, onClose func(), body func()) {
	kit.Dialog(open, func(panel ui.Element) {
		panel.Label(title).Style(kit.Panel(app, width), s.MaxHeight(s.Percent(88)))
		kit.DialogHead(app, title, key+":close", onClose)
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Gap(14)).Children(body)
	})
}

func inboxDialogs(app *state.App, m *model) {
	inboxNewDialog(app, m)
	inboxBindDialog(app, m)
	inboxEditDialog(app, m)
	inboxHookTurnOnDialog(app, m)
	inboxDialog(app, m.InboxSecretOpen, inboxSecretWidth, "inbox-secret", func() string {
		if cur := m.InboxSecret.Get(); cur != nil {
			return fill("connectors.inboxCreatedTitle", "name", cur.Name)
		}
		return i18n.T("connectors.inboxTitle")
	}, m.inboxSecretClose, func() {
		if created := m.InboxSecret.Peek(); created != nil {
			inboxSecretBody(app, m, created)
		}
	})
	inboxDialog(app, m.InboxHookMadeOpen, inboxSecretWidth, "inbox-hook-made", func() string {
		if cur := m.InboxHookMade.Get(); cur != nil {
			return fill("connectors.hookMadeTitle", "name", cur.Name)
		}
		return i18n.T("connectors.hookTitle")
	}, m.inboxHookMadeClose, func() {
		if made := m.InboxHookMade.Peek(); made != nil {
			inboxHookMadeBody(app, m, made)
		}
	})
}

func inboxSecretRow(app *state.App, m *model, labelKey, key, value string) {
	inboxField(app, i18n.T(labelKey), func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			ui.Box().Style(
				s.Grow(1), s.MinWidth(0), s.Padding(4, 8), s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				kit.Code(app, value).Selectable()
			})
			copyButton(m, "inbox-copy:"+key, "", func() string { return i18n.T("connectors.inboxCopy") }, nil, func() { m.copyText("inbox-copy:"+key, value) })
		})
	})
}

func inboxSecretBody(app *state.App, m *model, created *inboxCreated) {
	kit.WarningLine(app, i18n.T("connectors.inboxCreatedNote"))
	if created.Bot != nil {
		kit.Note(app, i18n.T("connectors.inboxBindRisk"))
	}
	inboxSecretRow(app, m, "connectors.inboxAddress", "url", created.URL)
	inboxSecretRow(app, m, "connectors.inboxKey", "recipient", created.Recipient)
	inboxSecretRow(app, m, "connectors.inboxToken", "token", created.Token)
	inboxSecretRow(app, m, "connectors.inboxCommand", "command", created.Command)
	kit.Note(app, i18n.T("connectors.inboxCopyPromptNote"))
	kit.Actions(func() {
		copyButton(m, "inbox-copy-prompt", "", func() string { return i18n.T("connectors.inboxCopyPrompt") }, nil, func() { m.copyText("inbox-copy-prompt", created.Prompt) })
		kit.Button(app, kit.ButtonProps{Key: "inbox-secret-done", Label: func() string { return i18n.T("connectors.inboxDone") }, Tone: kit.Primary, OnClick: m.inboxSecretClose})
	})
}

func inboxHookMadeBody(app *state.App, m *model, made *webhookMade) {
	noteKey, howKey := "connectors.hookMadeJson", "connectors.hookHowJson"
	if made.Webhook != nil && made.Webhook.Mode == "github" {
		noteKey, howKey = "connectors.hookMadeGithub", "connectors.hookHowGithub"
	}
	kit.WarningLine(app, i18n.T(noteKey))
	inboxSecretRow(app, m, "connectors.hookUrl", "hook-url", made.WebhookURL)
	if made.WebhookSecret != "" {
		inboxSecretRow(app, m, "connectors.hookSecret", "hook-secret", made.WebhookSecret)
	}
	kit.Note(app, i18n.T(howKey))
	kit.Note(app, i18n.T("connectors.hookLimits"))
	kit.Actions(func() {
		kit.Button(app, kit.ButtonProps{Key: "inbox-hook-secret-done", Label: func() string { return i18n.T("connectors.inboxDone") }, Tone: kit.Primary, OnClick: m.inboxHookMadeClose})
	})
}

func inboxField(app *state.App, label string, children func()) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Text(label).Style(
			s.FontSize(kit.Type(app).Meta),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		children()
	})
}

func inboxNameInput(app *state.App, value *ui.Signal[string], busy *ui.Signal[bool], key, placeholder string, submit func()) {
	inboxField(app, i18n.T("connectors.inboxName"), func() {
		input := ui.TextInput(value)
		input.Label(func() string { return i18n.T("connectors.inboxName") })
		input.Placeholder(func() string { return placeholder })
		input.Key(key)
		input.ReadOnly(func() bool { return busy.Get() })
		input.OnSubmit(submit)
		input.AutoFocus()
		input.Style(s.Of(kit.Input(app), s.Width(s.Fill)))
	})
}

func inboxErrorLine(app *state.App, text *ui.Signal[string]) {
	ui.Dynamic(func() {
		if msg := text.Get(); msg != "" {
			kit.ErrorLine(app, msg)
		}
	})
}

func inboxButtons(app *state.App, key, submit string, disabled func() bool, onCancel, onSubmit func()) {
	kit.Actions(func() {
		kit.Button(app, kit.ButtonProps{Key: key + "-cancel", Label: func() string { return i18n.T("connectors.cancel") }, OnClick: onCancel})
		kit.Button(app, kit.ButtonProps{Key: key + "-submit", Label: func() string { return i18n.T(submit) }, Tone: kit.Primary, Disabled: disabled, OnClick: onSubmit})
	})
}

func inboxHookModeField(app *state.App, value *ui.Signal[string], busy *ui.Signal[bool], key string, modes []string, onPick func(string)) {
	inboxField(app, i18n.T("connectors.hookReceives"), func() {
		ui.Dynamic(func() {
			selected := value.Get()
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(4), s.Align(s.Center)).Children(func() {
				for _, mode := range modes {
					label := mode
					if label == "" {
						label = "token"
					}
					choiceButton(app, key+":"+mode, i18n.T("connectors.hookMode."+label), selected == mode, busy.Get(),
						func() { onPick(mode) })
				}
			})
		})
		ui.Dynamic(func() {
			mode := value.Get()
			if mode == "" {
				mode = "token"
			}
			kit.Note(app, i18n.T("connectors.hookModeNote."+mode))
		})
	})
}

func inboxSelect(app *state.App, value *ui.Signal[string], busy *ui.Signal[bool], label, key string, options func() []string, name func(string) string, width s.Attr) {
	inboxField(app, label, func() {
		sel := ui.SelectNamed(value, options, name)
		sel.Key(key).Label(func() string { return label }).Style(kit.Select(app), width)
		sel.Disabled(func() bool { return busy.Get() })
	})
}

func inboxBotName(m *model, id string) (string, bool) {
	for _, bot := range m.inboxBots() {
		if bot.ID == id {
			return bot.Name, true
		}
	}
	return "", false
}

func inboxNewDialog(app *state.App, m *model) {
	title := func() string { return i18n.T("connectors.inboxNew") }
	inboxDialog(app, m.InboxNewOpen, inboxDialogWidth, "inbox-new", title, m.inboxNewClose, func() {
		ui.Watch(m.InboxNewBurst.Get, func(v, _ string) {
			digits := strings.Map(func(r rune) rune {
				if r < '0' || r > '9' {
					return -1
				}
				return r
			}, v)
			if digits != v {
				m.InboxNewBurst.Set(digits)
			}
		})
		inboxNameInput(app, m.InboxNewName, m.InboxNewBusy, "inbox-new-name", "Grok Bot", m.inboxCreate)
		inboxIconField(app, m, m.InboxNewIcon, m.InboxNewBusy, m.InboxNewError, m.InboxNewOpen, "inbox-new-icon")
		inboxHookModeField(app, m.InboxNewHook, m.InboxNewBusy, "inbox-new-hook", []string{"", "json", "github"}, func(mode string) {
			m.InboxNewHook.Set(mode)
			if mode != "" && m.InboxNewDest.Peek() == "agent" {
				m.InboxNewDest.Set("")
			}
		})
		options := func() []string {
			ids := []string{""}
			if m.InboxNewHook.Get() == "" {
				ids = append(ids, "agent")
			}
			for _, bot := range m.inboxBots() {
				ids = append(ids, "bot:"+bot.ID)
			}
			for _, routine := range m.InboxNewRoutines.Get() {
				ids = append(ids, "routine:"+routine.ID)
			}
			return ids
		}
		name := func(value string) string {
			switch {
			case value == "":
				return i18n.T("connectors.inboxDeliverOnly")
			case value == "agent":
				return i18n.T("connectors.inboxStartsAgent")
			}
			if id, ok := strings.CutPrefix(value, "bot:"); ok {
				if bot, found := inboxBotName(m, id); found {
					return fill("connectors.inboxStartsBot", "name", bot)
				}
			}
			if id, ok := strings.CutPrefix(value, "routine:"); ok {
				for _, routine := range m.InboxNewRoutines.Get() {
					if routine.ID == id {
						return fill("connectors.inboxStartsRoutine", "name", routine.Name)
					}
				}
			}
			return value
		}
		inboxSelect(app, m.InboxNewDest, m.InboxNewBusy, i18n.T("connectors.inboxPickRoutine"), "inbox-new-dest", options, name, s.Width(s.Fill))
		ui.Dynamic(func() {
			if strings.HasPrefix(m.InboxNewDest.Get(), "bot:") {
				risk := "connectors.inboxBindRisk"
				if m.InboxNewHook.Get() != "" {
					risk = "connectors.hookBindRisk"
				}
				kit.WarningLine(app, i18n.T(risk))
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(16), s.Align(s.Start), s.Wrap(true)).Children(func() {
			column := func(children func()) { ui.Column().Style(s.NoShrink(true)).Children(children) }
			column(func() {
				inboxSelect(app, m.InboxNewRate, m.InboxNewBusy, i18n.T("connectors.inboxRate"), "inbox-new-rate",
					func() []string { return []string{"1/m", "10/m", "1/s", "2/s", "5/s"} },
					func(v string) string { return v }, s.MinWidth(80))
			})
			column(func() {
				inboxField(app, i18n.T("connectors.inboxBurst"), func() {
					burst := ui.TextInput(m.InboxNewBurst)
					burst.Label(func() string { return i18n.T("connectors.inboxBurst") })
					burst.Key("inbox-new-burst")
					burst.ReadOnly(func() bool { return m.InboxNewBusy.Get() })
					burst.OnSubmit(m.inboxCreate)
					burst.Style(s.Of(kit.Input(app), s.MinWidth(0), s.Width(80)))
				})
			})
			column(func() {
				inboxSelect(app, m.InboxNewExpiry, m.InboxNewBusy, i18n.T("connectors.inboxExpiry"), "inbox-new-expiry",
					func() []string { return []string{"", "7d", "30d", "90d"} },
					func(v string) string {
						if v == "" {
							return i18n.T("connectors.inboxExpiryNever")
						}
						return fill("connectors.inboxExpiryDays", "days", strings.TrimSuffix(v, "d"))
					}, s.MinWidth(100))
			})
		})
		inboxErrorLine(app, m.InboxNewError)
		inboxButtons(app, "inbox-new", "connectors.inboxCreate", func() bool {
			return m.InboxNewBusy.Get() || strings.TrimSpace(m.InboxNewName.Get()) == ""
		}, m.inboxNewClose, m.inboxCreate)
	})
}

func inboxBindDialog(app *state.App, m *model) {
	title := func() string { return fill("connectors.inboxBindTitle", "name", m.InboxBindName.Get()) }
	inboxDialog(app, m.InboxBindOpen, inboxDialogWidth, "inbox-bind", title, m.inboxBindClose, func() {
		current := m.InboxBindPick.Peek()
		options := func() []string {
			ids := []string{""}
			found := current == ""
			for _, bot := range m.inboxBots() {
				ids = append(ids, bot.ID)
				found = found || bot.ID == current
			}
			if !found {
				ids = append(ids, current)
			}
			return ids
		}
		name := func(value string) string {
			if value == "" {
				return i18n.T("connectors.inboxDeliverOnly")
			}
			if bot, ok := inboxBotName(m, value); ok {
				return fill("connectors.inboxStartsBot", "name", bot)
			}
			return value
		}
		inboxSelect(app, m.InboxBindPick, m.InboxBindBusy, i18n.T("connectors.inboxGoesTo"), "inbox-bind-pick", options, name, s.Width(s.Fill))
		kit.WarningLine(app, i18n.T("connectors.inboxBindRisk")+" "+i18n.T("connectors.inboxBindLater"))
		inboxErrorLine(app, m.InboxBindError)
		inboxButtons(app, "inbox-bind", "connectors.inboxBindSave", func() bool {
			return m.InboxBindBusy.Get() || m.InboxBindPick.Get() == current
		}, m.inboxBindClose, m.inboxBindSave)
	})
}

func inboxEditDialog(app *state.App, m *model) {
	title := func() string {
		name := ""
		if token, ok := m.inboxToken(m.InboxEditID.Get()); ok {
			name = token.Name
		}
		return fill("connectors.inboxEdit", "name", name)
	}
	inboxDialog(app, m.InboxEditOpen, inboxDialogWidth, "inbox-edit", title, m.inboxEditClose, func() {
		inboxNameInput(app, m.InboxEditName, m.InboxEditBusy, "inbox-edit-name", "", m.inboxEditSave)
		inboxIconField(app, m, m.InboxEditIcon, m.InboxEditBusy, m.InboxEditError, m.InboxEditOpen, "inbox-edit-icon")
		inboxErrorLine(app, m.InboxEditError)
		inboxButtons(app, "inbox-edit", "connectors.save", func() bool {
			return m.InboxEditBusy.Get() || strings.TrimSpace(m.InboxEditName.Get()) == ""
		}, m.inboxEditClose, m.inboxEditSave)
	})
}

func inboxHookTurnOnDialog(app *state.App, m *model) {
	title := func() string { return fill("connectors.hookOnTitle", "name", m.InboxHookName.Get()) }
	inboxDialog(app, m.InboxHookOpen, inboxDialogWidth, "inbox-hook", title, m.inboxHookClose, func() {
		inboxHookModeField(app, m.InboxHookMode, m.InboxHookBusy, "inbox-hook-mode", []string{"json", "github"}, m.InboxHookMode.Set)
		if m.InboxHookAgentOnly.Peek() {
			kit.WarningLine(app, i18n.T("connectors.hookNeverAgent"))
		}
		inboxErrorLine(app, m.InboxHookError)
		inboxButtons(app, "inbox-hook", "connectors.hookOn", func() bool { return m.InboxHookBusy.Get() }, m.inboxHookClose, func() {
			m.inboxHook(m.InboxHookID.Peek(), "on", m.InboxHookMode.Peek())
		})
	})
}
