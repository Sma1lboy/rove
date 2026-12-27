package connectors

import (
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *model) inboxHook(id, op, mode string) {
	if m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"id": id, "op": op}
	if mode != "" {
		args["mode"] = mode
	}
	if token, ok := m.inboxToken(id); ok {
		var since any
		if token.Webhook != nil {
			since = token.Webhook.Since
		}
		args["expect"] = map[string]any{"createdAt": token.CreatedAt, "since": since}
	}
	fromDialog := op == "on" && m.InboxHookOpen.Peek()
	if fromDialog {
		m.InboxHookBusy.Set(true)
		m.InboxHookError.Set("")
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var made webhookMade
		err := m.call("inbox.tokenWebhook", args, &made, 30*time.Second)
		m.ui(func() {
			if fromDialog {
				m.InboxHookBusy.Set(false)
				if err != nil {
					m.InboxHookError.Set(inboxChannelError(err))
					m.updateInbox(func(v *inboxView) { v.Busy = false })
					return
				}
				m.InboxHookOpen.Set(false)
				m.InboxHookError.Set("")
			}
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
			})
			if err == nil && op != "off" {
				m.InboxHookMade.Set(&made)
				m.InboxHookMadeOpen.Set(true)
			}
			if err == nil && op == "off" {
				m.InboxHookMadeOpen.Set(false)
				m.InboxHookMade.Set(nil)
			}
			m.loadInbox()
		})
	}()
}

func (m *model) inboxBindOpen(token inboxToken) {
	pick := ""
	if token.Bot != nil {
		pick = token.Bot.ID
	}
	name := token.Name
	if name == "" {
		name = token.ID
	}
	m.InboxBindID.Set(token.ID)
	m.InboxBindName.Set(name)
	m.InboxBindPick.Set(pick)
	m.InboxBindError.Set("")
	m.InboxBindBusy.Set(false)
	m.InboxBindOpen.Set(true)
}

func (m *model) inboxBindClose() {
	if m.InboxBindBusy.Peek() {
		return
	}
	m.InboxBindOpen.Set(false)
	m.InboxBindError.Set("")
}

func (m *model) inboxBindSave() {
	if m.InboxBindBusy.Peek() {
		return
	}
	id := m.InboxBindID.Peek()
	token, ok := m.inboxToken(id)
	if !ok {
		m.InboxBindOpen.Set(false)
		return
	}
	pick := m.InboxBindPick.Peek()
	args := map[string]any{"id": id, "expect": inboxSeenAs(token)}
	if pick == "" {
		args["bot"] = nil
	} else {
		if !m.hasInboxFeature("bot") {
			m.InboxBindError.Set(i18n.Peek("connectors.inboxBotUnsupported"))
			return
		}
		var chosen *botChoice
		for _, bot := range m.inboxBots() {
			b := bot
			if b.ID == pick {
				chosen = &b
				break
			}
		}
		if chosen == nil {
			m.InboxBindError.Set(i18n.Peek("connectors.unknownError"))
			return
		}
		args["bot"] = chosen.ID
		args["botTask"] = chosen.TaskID
	}
	m.InboxBindBusy.Set(true)
	m.InboxBindError.Set("")
	go func() {
		err := m.outcome("inbox.tokenBind", args, 20*time.Second)
		m.ui(func() {
			m.InboxBindBusy.Set(false)
			if err != nil {
				m.InboxBindError.Set(inboxChannelError(err))
				return
			}
			m.InboxBindOpen.Set(false)
			m.InboxBindError.Set("")
			m.loadInbox()
		})
	}()
}

func (m *model) inboxEditOpen(token inboxToken) {
	name := token.Name
	if name == "" {
		name = token.ID
	}
	icon := "inbox"
	if token.Icon != nil && *token.Icon != "" {
		icon = *token.Icon
	}
	m.InboxEditID.Set(token.ID)
	m.InboxEditName.Set(name)
	m.InboxEditIcon.Set(icon)
	m.InboxEditError.Set("")
	m.InboxEditBusy.Set(false)
	m.InboxEditOpen.Set(true)
}

func (m *model) inboxEditClose() {
	if m.InboxEditBusy.Peek() {
		return
	}
	m.InboxEditOpen.Set(false)
	m.InboxEditError.Set("")
}

func (m *model) inboxEditSave() {
	if m.InboxEditBusy.Peek() {
		return
	}
	id := m.InboxEditID.Peek()
	token, ok := m.inboxToken(id)
	if !ok {
		m.InboxEditOpen.Set(false)
		return
	}
	name := strings.TrimSpace(m.InboxEditName.Peek())
	if name == "" {
		return
	}
	icon := m.InboxEditIcon.Peek()
	curIcon := "inbox"
	if token.Icon != nil && *token.Icon != "" {
		curIcon = *token.Icon
	}
	args := map[string]any{
		"id": id,
		"expect": map[string]any{
			"createdAt": token.CreatedAt,
			"name":      token.Name,
			"icon":      token.Icon,
		},
	}
	changed := false
	if name != token.Name {
		args["name"] = name
		changed = true
	}
	if icon != curIcon {
		if icon == "inbox" {
			args["icon"] = nil
		} else {
			args["icon"] = icon
		}
		changed = true
	}
	if !changed {
		m.InboxEditOpen.Set(false)
		return
	}
	m.InboxEditBusy.Set(true)
	m.InboxEditError.Set("")
	go func() {
		err := m.outcome("inbox.tokenEdit", args, 20*time.Second)
		m.ui(func() {
			m.InboxEditBusy.Set(false)
			if err != nil {
				m.InboxEditError.Set(inboxChannelError(err))
				return
			}
			m.InboxEditOpen.Set(false)
			m.InboxEditError.Set("")
			m.loadInbox()
		})
	}()
}

func (m *model) inboxHookOpen(token inboxToken) {
	name := token.Name
	if name == "" {
		name = token.ID
	}
	m.InboxHookID.Set(token.ID)
	m.InboxHookName.Set(name)
	m.InboxHookMode.Set("github")
	m.InboxHookAgentOnly.Set(token.Agent && token.RoutineID == nil && token.Bot == nil)
	m.InboxHookError.Set("")
	m.InboxHookBusy.Set(false)
	m.InboxHookOpen.Set(true)
}

func (m *model) inboxHookClose() {
	if m.InboxHookBusy.Peek() {
		return
	}
	m.InboxHookOpen.Set(false)
	m.InboxHookError.Set("")
}

func (m *model) inboxSecretClose() {
	m.InboxSecretOpen.Set(false)
	m.InboxSecret.Set(nil)
}

func (m *model) inboxHookMadeClose() {
	m.InboxHookMadeOpen.Set(false)
	m.InboxHookMade.Set(nil)
}
