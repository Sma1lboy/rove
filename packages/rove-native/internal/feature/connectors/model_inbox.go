package connectors

import (
	"encoding/json"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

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
				if err != nil {
					v.Err = kit.ErrorText(err)
					return
				}
				v.Loaded = true
				v.Err = ""
				v.Status = status
			})
		})
	})
}

func (m *model) inboxRetry() {
	m.updateInbox(func(v *inboxView) { v.Err = "" })
	m.loadInbox()
}

func (m *model) inboxCancelConfirm() {
	m.updateInbox(func(v *inboxView) { v.Confirm = "" })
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
	m.updateInbox(func(v *inboxView) { v.Busy = true })
	go func() {
		var addr inboxAddress
		err := m.call("inbox.rotate", map[string]any{}, &addr, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) { v.Busy = false; v.Confirm = "" })
			if err != nil {
				kit.ToastError(m.ctx, err)
			} else {
				kit.Toast(m.ctx, "", i18n.Peek("connectors.inboxRotated"))
			}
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

func (m *model) inboxNewClose() { m.InboxNewOpen.Set(false) }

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

var inboxUnsupported = map[string]string{
	"bot":     "connectors.inboxBotUnsupported",
	"webhook": "connectors.hookUnsupported",
	"logo":    "connectors.inboxLogoUnsupported",
}

// inboxMissingFeature asks the running Rove, off the UI thread, for the first
// of features it cannot do.
func (m *model) inboxMissingFeature(features ...string) (string, error) {
	var status inboxStatus
	if err := m.call("inbox.status", map[string]any{}, &status, 15*time.Second); err != nil {
		return "", err
	}
	for _, f := range features {
		if !slices.Contains(status.Features, f) {
			return f, nil
		}
	}
	return "", nil
}

func (m *model) inboxDialogError(open *ui.Signal[bool], errSig *ui.Signal[string], err error) {
	if open.Peek() {
		errSig.Set(inboxChannelError(err))
		return
	}
	kit.Toast(m.ctx, "error", inboxChannelError(err))
}

func (m *model) inboxCreate() {
	name := strings.TrimSpace(m.InboxNewName.Peek())
	if name == "" || m.InboxNewBusy.Peek() {
		return
	}
	args := map[string]any{"name": name}
	var needs []string
	bot := ""
	dest := m.InboxNewDest.Peek()
	hook := m.InboxNewHook.Peek()
	switch {
	case strings.HasPrefix(dest, "bot:"):
		bot = strings.TrimPrefix(dest, "bot:")
		needs = append(needs, "bot")
		args["bot"] = bot
		for _, choice := range m.inboxBots() {
			if choice.ID == bot {
				args["botTask"] = choice.TaskID
				break
			}
		}
	case strings.HasPrefix(dest, "routine:"):
		args["to"] = dest
	case dest == "agent" && hook == "":
		args["agent"] = true
	}
	if hook == "json" || hook == "github" {
		needs = append(needs, "webhook")
		args["webhook"] = hook
	}
	if icon := m.InboxNewIcon.Peek(); strings.HasPrefix(icon, "data:") {
		needs = append(needs, "logo")
		args["logo"] = icon
	} else if icon != "" && icon != "inbox" {
		args["icon"] = icon
	}
	args["rate"] = m.InboxNewRate.Peek()
	burst, _ := strconv.Atoi(m.InboxNewBurst.Peek())
	args["burst"] = burst
	if expiry := m.InboxNewExpiry.Peek(); expiry != "" {
		args["expires"] = expiry
	}
	m.InboxNewBusy.Set(true)
	m.InboxNewError.Set("")
	go func() {
		var created inboxCreated
		var missing string
		var err error
		if len(needs) > 0 {
			missing, err = m.inboxMissingFeature(needs...)
		}
		if err == nil && missing == "" {
			err = m.call("inbox.tokenAdd", args, &created, 30*time.Second)
		}
		m.ui(func() {
			m.InboxNewBusy.Set(false)
			switch {
			case missing != "":
				m.InboxNewError.Set(i18n.Peek(inboxUnsupported[missing]))
			case err != nil:
				m.inboxDialogError(m.InboxNewOpen, m.InboxNewError, err)
			case bot != "" && (created.Bot == nil || created.Bot.ID != bot):
				m.InboxNewError.Set(i18n.Peek("connectors.inboxBotUnsupported"))
				m.loadInbox()
			default:
				m.InboxNewOpen.Set(false)
				if created.WebhookURL != "" {
					m.InboxHookMade.Set(&webhookMade{
						ID: created.ID, Name: created.Name, Webhook: created.Webhook,
						WebhookURL: created.WebhookURL, WebhookSecret: created.WebhookSecret,
						Bot: created.Bot,
					})
					m.InboxHookMadeOpen.Set(true)
				} else {
					m.InboxSecret.Set(&created)
					m.InboxSecretOpen.Set(true)
				}
				m.loadInbox()
			}
		})
	}()
}

func (m *model) inboxIssue(id string) {
	if m.Inbox.Peek().Busy {
		return
	}
	args := map[string]any{"id": id, "pending": true}
	if token, ok := m.inboxToken(id); ok {
		args["expect"] = inboxSeenAs(token)
		args["pending"] = token.Pending
	}
	m.updateInbox(func(v *inboxView) { v.Busy = true })
	go func() {
		var created inboxCreated
		err := m.call("inbox.tokenIssue", args, &created, 30*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) { v.Busy = false; v.Confirm = "" })
			if err != nil {
				kit.Toast(m.ctx, "error", inboxChannelError(err))
			} else {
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
	m.updateInbox(func(v *inboxView) { v.Busy = true })
	go func() {
		var reply struct {
			Revoked bool `json:"revoked"`
		}
		err := m.call("inbox.tokenRevoke", map[string]any{"id": id}, &reply, 20*time.Second)
		m.ui(func() {
			m.updateInbox(func(v *inboxView) {
				v.Busy = false
				if err == nil {
					v.Confirm = ""
				}
			})
			switch {
			case err != nil:
				kit.ToastError(m.ctx, err)
			case !reply.Revoked:
				kit.Toast(m.ctx, "error", fill("connectors.inboxRevokeMissing", "id", id))
			}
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
	switch kit.ErrorCode(err) {
	case "STALE":
		return i18n.Peek("connectors.inboxStale")
	case "NAME_TAKEN":
		return i18n.Peek("connectors.inboxNameTaken")
	}
	return kit.ErrorText(err)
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
