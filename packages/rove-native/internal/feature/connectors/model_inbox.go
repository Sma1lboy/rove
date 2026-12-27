package connectors

import (
	"encoding/json"
	"errors"
	"path"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type routineOption struct {
	ID   string
	Name string
}

func (m *model) loadInbox() {
	m.schedule("inbox", func() {
		var status inboxStatus
		err := m.call("inbox.status", map[string]any{}, &status, 15*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Status = status
				}
			})
		})
	})
}

func (m *model) updateInbox(fn func(*inboxView)) {
	v := m.Inbox.Peek()
	fn(&v)
	m.Inbox.Set(v)
}

func (m *model) inboxRotate() {
	if m.Inbox.Peek().Busy {
		return
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = ""; v.Notice = "" })
	go func() {
		var addr inboxAddress
		err := m.call("inbox.rotate", map[string]any{}, &addr, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Notice = i18n.Peek("connectors.inboxRotated")
			})
			m.loadInbox()
		})
	}()
}

func (m *model) inboxNewOpen() {
	m.InboxNewName.Set("")
	m.InboxNewIcon.Set("inbox")
	m.InboxNewHook.Set("")
	m.InboxNewDest.Set("")
	m.InboxNewRate.Set("2/s")
	m.InboxNewBurst.Set("5")
	m.InboxNewExpiry.Set("")
	m.InboxNewError.Set("")
	m.InboxNewBusy.Set(false)
	m.InboxNewOpen.Set(true)
	m.inboxLoadRoutines()
}

func (m *model) inboxNewClose() {
	if m.InboxNewBusy.Peek() {
		return
	}
	m.InboxNewOpen.Set(false)
	m.InboxNewError.Set("")
}

func (m *model) inboxLoadRoutines() {
	go func() {
		var reply struct {
			Automations []struct {
				ID     string          `json:"id"`
				Name   string          `json:"name"`
				Script json.RawMessage `json:"script"`
			} `json:"automations"`
		}
		if err := m.call("routine.list", map[string]any{}, &reply, 10*time.Second); err != nil {
			return
		}
		options := make([]routineOption, 0, len(reply.Automations))
		for _, auto := range reply.Automations {
			if auto.ID == "" || (len(auto.Script) > 0 && string(auto.Script) != "null") {
				continue
			}
			name := auto.Name
			if name == "" {
				name = auto.ID
			}
			options = append(options, routineOption{ID: auto.ID, Name: name})
		}
		m.ui(func() { m.InboxNewRoutines.Set(options) })
	}()
}

func (m *model) inboxCreate() {
	name := strings.TrimSpace(m.InboxNewName.Peek())
	if name == "" || m.InboxNewBusy.Peek() {
		return
	}
	args := map[string]any{"name": name}
	if icon := m.InboxNewIcon.Peek(); icon != "" && icon != "inbox" {
		args["icon"] = icon
	}
	hook := m.InboxNewHook.Peek()
	if hook == "json" || hook == "github" {
		if len(m.Inbox.Peek().Status.Features) > 0 && !m.hasInboxFeature("webhook") {
			m.InboxNewError.Set(i18n.Peek("connectors.hookUnsupported"))
			return
		}
		args["webhook"] = hook
	}
	dest := m.InboxNewDest.Peek()
	switch {
	case strings.HasPrefix(dest, "bot:"):
		if !m.hasInboxFeature("bot") {
			m.InboxNewError.Set(i18n.Peek("connectors.inboxBotUnsupported"))
			return
		}
		id := strings.TrimPrefix(dest, "bot:")
		var chosen *botChoice
		for _, bot := range m.inboxBots() {
			b := bot
			if b.ID == id {
				chosen = &b
				break
			}
		}
		if chosen == nil {
			m.InboxNewError.Set(i18n.Peek("connectors.unknownError"))
			return
		}
		args["bot"] = chosen.ID
		args["botTask"] = chosen.TaskID
	case strings.HasPrefix(dest, "routine:"):
		args["to"] = dest
	case dest == "agent" && hook == "":
		args["agent"] = true
	}
	if rate := strings.TrimSpace(m.InboxNewRate.Peek()); rate != "" {
		args["rate"] = rate
	}
	burst := 5
	if n, err := strconv.Atoi(strings.TrimSpace(m.InboxNewBurst.Peek())); err == nil && n > 0 {
		burst = n
	}
	args["burst"] = burst
	if expiry := m.InboxNewExpiry.Peek(); expiry != "" {
		args["expires"] = expiry
	}
	m.InboxNewBusy.Set(true)
	m.InboxNewError.Set("")
	m.updateInbox(func(v *inboxView) { v.Busy = true })
	go func() {
		var created inboxCreated
		err := m.call("inbox.tokenAdd", args, &created, 30*time.Second)
		m.ui(func() {
			m.InboxNewBusy.Set(false)
			m.updateInbox(func(v *inboxView) { v.Busy = false })
			if err != nil {
				m.InboxNewError.Set(inboxChannelError(err))
				return
			}
			m.InboxNewOpen.Set(false)
			m.InboxNewError.Set("")
			m.InboxNewName.Set("")
			if created.Webhook != nil || created.WebhookURL != "" {
				made := webhookMade{
					ID: created.ID, Name: created.Name, Webhook: created.Webhook,
					WebhookURL: created.WebhookURL, WebhookSecret: created.WebhookSecret,
					Bot: created.Bot,
				}
				m.InboxHookMade.Set(&made)
				m.InboxHookMadeOpen.Set(true)
			} else {
				m.InboxSecret.Set(&created)
				m.InboxSecretOpen.Set(true)
			}
			m.loadInbox()
		})
	}()
}

func (m *model) inboxIssue(id string) {
	if m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"id": id}
	if token, ok := m.inboxToken(id); ok {
		args["expect"] = inboxSeenAs(token)
		if token.Pending {
			args["pending"] = true
		}
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var created inboxCreated
		err := m.call("inbox.tokenIssue", args, &created, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
			})
			if err == nil {
				m.InboxSecret.Set(&created)
				m.InboxSecretOpen.Set(true)
			}
			m.loadInbox()
		})
	}()
}

func (m *model) inboxRevoke(id string) {
	if m.Inbox.Peek().Busy {
		return
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true; v.Error = ""; v.Confirm = "" })
	go func() {
		var reply struct {
			Revoked bool `json:"revoked"`
		}
		err := m.call("inbox.tokenRevoke", map[string]any{"id": id}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadInbox()
		})
	}()
}

func (m *model) inboxToken(id string) (inboxToken, bool) {
	for _, token := range m.Inbox.Peek().Status.Tokens {
		if token.ID == id {
			return token, true
		}
	}
	return inboxToken{}, false
}

func inboxSeenAs(token inboxToken) map[string]any {
	var bot any
	if token.Bot != nil {
		bot = map[string]any{"id": token.Bot.ID, "createdAt": token.Bot.CreatedAt}
	}
	var issued any
	if token.IssuedAt != nil {
		issued = *token.IssuedAt
	}
	return map[string]any{
		"createdAt": token.CreatedAt,
		"bot":       bot,
		"issuedAt":  issued,
	}
}

func inboxChannelError(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "STALE":
			return i18n.Peek("connectors.inboxStale")
		case "NAME_TAKEN":
			return i18n.Peek("connectors.inboxNameTaken")
		case "BOT_UNSUPPORTED":
			return i18n.Peek("connectors.inboxBotUnsupported")
		}
	}
	return kit.ErrorText(err)
}

func (m *model) hasInboxFeature(feature string) bool {
	for _, f := range m.Inbox.Peek().Status.Features {
		if f == feature {
			return true
		}
	}
	return false
}

func (m *model) inboxBots() []botChoice {
	out := make([]botChoice, 0, 8)
	for _, task := range m.app.Tasks.Peek() {
		if task.Connector != "bot" || task.Archived {
			continue
		}
		id := task.ID
		if repo := strings.TrimSpace(strings.ReplaceAll(task.Repo, "\\", "/")); repo != "" {
			if base := path.Base(repo); base != "" && base != "." && base != "/" {
				id = base
			}
		}
		name := task.Name()
		if name == "" {
			name = id
		}
		out = append(out, botChoice{ID: id, Name: name, TaskID: task.ID})
	}
	return out
}
