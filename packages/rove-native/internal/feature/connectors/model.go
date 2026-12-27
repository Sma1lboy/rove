package connectors

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

func (m *model) ui(fn func()) {
	if m.post != nil {
		m.post(fn)
	} else {
		m.app.Post(fn)
	}
}

func (m *model) watchBridge() {
	client := m.app.Client
	client.On("connectors", func(json.RawMessage) {
		if m.app.Page.Peek() == "connectors" {
			m.loadChats()
		}
	})
	client.On("phones", func(json.RawMessage) {
		if m.app.Page.Peek() == "connectors" {
			m.loadPhones()
		}
	})
	client.On("tasks.patch", func(raw json.RawMessage) {
		if m.app.Page.Peek() != "connectors" || m.Selected.Peek() != "inbox" {
			return
		}
		var fields map[string]json.RawMessage
		if json.Unmarshal(raw, &fields) != nil {
			return
		}
		if v, ok := fields["inboxStamp"]; ok && string(v) != "null" {
			m.loadInbox()
		}
	})
	client.OnOpen(func() {
		if m.app.Page.Peek() == "connectors" {
			m.reloadAll()
		}
	})
}

func (m *model) call(op string, args any, out any, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return m.request(ctx, op, args, out)
}

func (m *model) outcome(op string, args any, timeout time.Duration) error {
	var raw json.RawMessage
	if err := m.call(op, args, &raw, timeout); err != nil {
		return err
	}
	var out struct {
		OK      *bool  `json:"ok"`
		Message string `json:"message"`
		Reason  string `json:"reason"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	if out.OK != nil && !*out.OK {
		if out.Message != "" {
			return errors.New(out.Message)
		}
		if out.Reason != "" {
			return errors.New(out.Reason)
		}
		return errors.New(i18n.Peek("connectors.unknownError"))
	}
	return nil
}

func (m *model) schedule(key string, work func()) {
	m.mu.Lock()
	if m.loading[key] {
		m.pending[key] = true
		m.mu.Unlock()
		return
	}
	m.loading[key] = true
	m.mu.Unlock()
	go func() {
		for {
			work()
			m.mu.Lock()
			if !m.pending[key] {
				m.loading[key] = false
				m.mu.Unlock()
				return
			}
			m.pending[key] = false
			m.mu.Unlock()
		}
	}()
}

func (m *model) afterStatus() {
	gh := m.Github.Peek()
	ph := m.Phones.Peek()
	ch := m.Chats.Peek()
	e2b := m.E2B.Peek()
	all := gh.Loaded && ph.Loaded && ch.Loaded && e2b.Loaded
	chatsOK := ch.Loaded && ch.Err == ""
	placed := all || (chatsOK && (m.Late.Peek() || (gh.Loaded && ph.Loaded && e2b.Loaded)))
	if placed != m.Placed.Peek() {
		m.Placed.Set(placed)
	}
	if all && m.Selected.Peek() == "" {
		m.Selected.Set(firstConnector(m.onMap()))
	}
}

func (m *model) loadAll() {
	m.loadGithub()
	m.loadPhones()
	m.loadChats()
	m.loadE2B()
}

func (m *model) refreshDetail(id string) {
	switch id {
	case "github":
		m.loadGithub()
	case "phone":
		m.loadPhones()
	case "lark", "weixin":
		m.loadChats()
	case "e2b":
		m.loadE2B()
	case "machines":
		m.loadMachines()
	case "inbox":
		m.loadInbox()
	case "mcp":
		m.loadMCP()
	}
}

func (m *model) reloadAll() {
	m.loadAll()
	if id := m.Selected.Peek(); id != "" {
		m.refreshDetail(id)
	}
}

func (m *model) mount() {
	m.ensureStarted()
	m.loadAll()
	if id := m.Selected.Peek(); id != "" {
		m.refreshDetail(id)
	}
}

func (m *model) ensureStarted() {
	if m.started {
		return
	}
	m.started = true
}

func (m *model) rows() []string {
	if !m.chatsOK() {
		return append([]string(nil), allRows...)
	}
	rows := m.Chats.Peek().Rows
	out := make([]string, 0, len(allRows))
	for _, id := range allRows {
		if id == "lark" || id == "weixin" {
			if chatRow(rows, id) == nil {
				continue
			}
		}
		out = append(out, id)
	}
	return out
}

func (m *model) onMap() map[string]*bool {
	on := map[string]*bool{}
	gh := m.Github.Peek()
	if gh.Loaded && gh.Err == "" && gh.Probe.Status != nil {
		on["github"] = new(gh.Probe.Status.Account != nil && *gh.Probe.Status.Account != "")
	}
	ph := m.Phones.Peek()
	if ph.Loaded && ph.Err == "" {
		on["phone"] = new(len(ph.Phones) > 0)
	}
	e2b := m.E2B.Peek()
	if e2b.Loaded && e2b.Err == "" {
		on["e2b"] = new(e2b.Status.Key != nil)
	}
	ch := m.Chats.Peek()
	if ch.Loaded && ch.Err == "" {
		for _, row := range ch.Rows {
			if row.ID == "lark" || row.ID == "weixin" {
				on[row.ID] = new(row.Connected)
			}
		}
	}
	return on
}

func (m *model) shown() string {
	rows := m.rows()
	selected := m.Selected.Peek()
	if selected != "" && containsString(rows, selected) {
		return selected
	}
	return "github"
}

func containsString(list []string, v string) bool {
	for _, item := range list {
		if item == v {
			return true
		}
	}
	return false
}

func (m *model) selectConnector(id string) {
	if !containsString(allRows, id) {
		return
	}
	m.Selected.Set(id)
	m.ChatBotPick.Set("")
	if id != "lark" && id != "weixin" {
		m.updateChats(func(v *chatView) { v.DisconnectID = "" })
	}
	m.ChatEditing.Set("")
	m.ChatAllowDraft.Set("")
	m.ChatToneDraft.Set("")
	m.BotConfirm.Set(nil)
	m.refreshDetail(id)
}

func (m *model) takeFocus(focus string) {
	if focus == "" {
		return
	}
	m.app.ConnectorFocus.Set("")
	target := connectorOf(focus)
	if target == "" {
		return
	}
	m.Selected.Set(target)
	m.ChatBotPick.Set("")
	m.ChatEditing.Set("")
	m.BotConfirm.Set(nil)
	m.refreshDetail(target)
	m.flash(target)
}

func (m *model) cancelFlash() {
	if m.flashAt != nil {
		m.flashAt()
		m.flashAt = nil
	}
	if m.flashClear != nil {
		m.flashClear()
		m.flashClear = nil
	}
}

func (m *model) flash(id string) {
	m.cancelFlash()
	m.Flash.Set("")
	if m.ctx == nil {
		m.Flash.Set(id)
		return
	}
	m.flashAt = m.ctx.After(1500*time.Millisecond, func() {
		m.flashAt = nil
		m.Flash.Set(id)
		m.flashClear = m.ctx.After(1800*time.Millisecond, func() {
			m.flashClear = nil
			if m.Flash.Peek() == id {
				m.Flash.Set("")
			}
		})
	})
}

func (m *model) setPoll(kind string, d time.Duration) {
	if m.pollKind == kind {
		return
	}
	m.cancelPoll()
	m.pollKind = kind
	if kind == "" || m.ctx == nil || d <= 0 {
		return
	}
	var arm func()
	arm = func() {
		m.pollCancel = m.ctx.After(d, func() {
			m.pollCancel = nil
			if m.pollKind != kind {
				return
			}
			switch {
			case strings.HasPrefix(kind, "phone"):
				m.loadPhones()
			case kind == "login2":
				m.loadGithub()
				for _, row := range m.Machines.Peek().Rows {
					if row.State == "online" {
						m.probeMachine(row.Alias)
					}
				}
			}
			if m.pollKind == kind {
				arm()
			}
		})
	}
	arm()
}

func (m *model) cancelPoll() {
	if m.pollCancel != nil {
		m.pollCancel()
		m.pollCancel = nil
	}
}

func (m *model) loadStatusFor(id string) {
	switch id {
	case "github", "phone", "lark", "weixin", "e2b":
		m.refreshDetail(id)
	}
}

func (m *model) copyText(text string) {
	if text == "" {
		return
	}
	if m.ctx != nil {
		m.ctx.WriteClipboard(text)
		m.ctx.AddToast(ui.Toast{Title: i18n.Peek("connectors.copied")})
	}
}
