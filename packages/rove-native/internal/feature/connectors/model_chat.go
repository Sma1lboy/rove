package connectors

import (
	"encoding/json"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type botChoice struct {
	ID     string
	Name   string
	TaskID string
}

type chatBotConfirm struct {
	ChatID   string
	ChatName string
	FromTask string
	FromName string
	ToTask   string
	ToName   string
	Release  bool
}

func (m *model) loadChats() {
	m.schedule("chats", func() {
		var list chatList
		err := m.call("connectors.chat", map[string]any{}, &list, 15*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
				} else {
					v.Err = ""
					v.Rows = list.Connectors
				}
			})
			m.syncChatPick()
			m.afterStatus()
		})
	})
}

func (m *model) updateChats(fn func(*chatView)) {
	v := m.Chats.Peek()
	fn(&v)
	m.Chats.Set(v)
}

func (m *model) chatsOK() bool {
	v := m.Chats.Peek()
	return v.Loaded && v.Err == ""
}

func (m *model) chatConnect(id string) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Notice = "" })
	go func() {
		var out struct {
			OK      *bool  `json:"ok"`
			Message string `json:"message"`
		}
		err := m.call("connectors.chatConnect", map[string]any{"id": id}, &out, 30*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err == nil && out.OK != nil && !*out.OK {
					v.Notice = out.Message
				}
			})
			m.toastChat(err)
			m.loadChats()
		})
	}()
}

func (m *model) toastChat(err error) {
	if err != nil {
		kit.Toast(m.ctx, "", kit.ErrorText(err))
	}
}

func (m *model) chatDisconnect(id string) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = id })
	go func() {
		err := m.outcome("connectors.chatDisconnect", map[string]any{"id": id}, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				v.DisconnectID = ""
			})
			m.toastChat(err)
			m.loadChats()
		})
	}()
}

func (m *model) chatUpdate(id string, args map[string]any, done func()) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	payload := map[string]any{"id": id}
	for k, v := range args {
		payload[k] = v
	}
	m.updateChats(func(v *chatView) { v.BusyID = id })
	go func() {
		err := m.outcome("connectors.chatUpdate", payload, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) { v.BusyID = "" })
			m.toastChat(err)
			if err == nil && done != nil {
				done()
			}
			m.loadChats()
		})
	}()
}

type handError struct {
	text string
	rows []chatStatus
}

func goesTo(c chatBotConfirm, rows []chatStatus) string {
	row := chatRow(rows, c.ChatID)
	if row == nil || row.BotTaskID == "" {
		return fillT("connectors.handGoesNone", "name", c.ChatName)
	}
	who := row.BotName
	if who == "" {
		who = row.BotTaskID
	}
	return fillT("connectors.handGoes", "name", c.ChatName, "who", who)
}

func (m *model) moveBot(c chatBotConfirm) *handError {
	held := func(rows []chatStatus) string {
		if row := chatRow(rows, c.ChatID); row != nil {
			return row.BotTaskID
		}
		return ""
	}
	fail := func(key string, err error) *handError {
		return &handError{text: fillT(key, "name", c.ChatName, "from", c.FromName) + " (" + kit.ErrorText(err) + ")"}
	}
	var before, after chatList
	if err := m.call("connectors.chat", map[string]any{}, &before, 15*time.Second); err != nil {
		return fail("connectors.handNotTried", err)
	}
	if held(before.Connectors) != c.FromTask {
		return &handError{text: fillT("connectors.handChanged") + " " + goesTo(c, before.Connectors), rows: before.Connectors}
	}
	var to any
	if c.ToTask != "" {
		to = c.ToTask
	}
	var raw json.RawMessage
	if err := m.call("connectors.chatUpdate", map[string]any{"id": c.ChatID, "botTaskId": to}, &raw, 20*time.Second); err != nil {
		if kit.ErrorCode(err) != "" && !kit.Offline(err) && !kit.Uncertain(err) {
			if c.FromTask != "" {
				return fail("connectors.handStays", err)
			}
			return fail("connectors.handStaysNone", err)
		}
		return fail("connectors.handUnknown", err)
	}
	if err := m.call("connectors.chat", map[string]any{}, &after, 15*time.Second); err != nil {
		return fail("connectors.handUnknown", err)
	}
	if held(after.Connectors) != c.ToTask {
		return &handError{text: fillT("connectors.handNotThere") + " " + goesTo(c, after.Connectors), rows: after.Connectors}
	}
	return nil
}

func (m *model) chatHand(c chatBotConfirm, confirmed bool) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = c.ChatID })
	m.HandBusy.Set(true)
	m.HandError.Set("")
	go func() {
		fail := m.moveBot(c)
		m.ui(func() {
			m.HandBusy.Set(false)
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if fail != nil && fail.rows != nil {
					v.Rows = fail.rows
				}
			})
			switch {
			case fail == nil:
				m.HandOpen.Set(false)
				key := "connectors.handNow"
				if c.ToTask == "" {
					key = "connectors.handNowNone"
				}
				kit.Toast(m.ctx, "", fillT(key, "name", c.ChatName, "to", c.ToName))
			case confirmed:
				m.HandError.Set(fail.text)
			default:
				kit.Toast(m.ctx, "error", fail.text)
			}
			m.syncChatPick()
			m.loadChats()
		})
	}()
}

func (m *model) chatBots() []botChoice {
	out := make([]botChoice, 0, 8)
	for _, task := range m.app.Tasks.Peek() {
		if task.Connector != "bot" {
			continue
		}
		name := task.Name()
		if name == "" {
			name = task.ID
		}
		out = append(out, botChoice{ID: task.ID, Name: name})
	}
	return out
}

func (m *model) botName(id string) string {
	for _, task := range m.app.Tasks.Peek() {
		if task.ID == id {
			name := task.Name()
			if name != "" {
				return name
			}
		}
	}
	for _, row := range m.Chats.Peek().Rows {
		if row.BotTaskID == id && row.BotName != "" {
			return row.BotName
		}
	}
	return id
}

func (m *model) chatSetBot(id, taskID string) {
	rows := m.Chats.Peek().Rows
	row := chatRow(rows, id)
	m.syncChatPick()
	if row == nil || (row.BotTaskID == taskID) {
		return
	}
	nameKey := "connectors.larkName"
	if id == "weixin" {
		nameKey = "connectors.weixinName"
	}
	c := chatBotConfirm{
		ChatID:   id,
		ChatName: i18n.Peek(nameKey),
		FromTask: row.BotTaskID,
		FromName: row.BotName,
		ToTask:   taskID,
		Release:  taskID == "",
	}
	if c.FromName == "" && row.BotTaskID != "" {
		c.FromName = m.botName(row.BotTaskID)
	}
	if taskID != "" {
		c.ToName = m.botName(taskID)
	}
	if c.FromTask == "" {
		m.chatHand(c, false)
		return
	}
	m.BotConfirm.Set(&c)
	m.HandError.Set("")
	m.HandOpen.Set(true)
}

func (m *model) chatAddAllow(id, value string) {
	value = strings.TrimSpace(value)
	if value == "" {
		return
	}
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil {
		return
	}
	for _, allow := range row.Allow {
		if allow == value {
			m.closeChatEdit()
			return
		}
	}
	next := append(append([]string(nil), row.Allow...), value)
	m.chatUpdate(id, map[string]any{"allow": next}, m.closeChatEdit)
}

func (m *model) closeChatEdit() {
	m.ChatEditing.Set("")
	m.ChatAllowDraft.Set("")
}

func (m *model) chatRemoveAllow(id, value string) {
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil {
		return
	}
	next := make([]string, 0, len(row.Allow))
	for _, allow := range row.Allow {
		if allow != value {
			next = append(next, allow)
		}
	}
	m.chatUpdate(id, map[string]any{"allow": next}, nil)
}

func (m *model) chatSetTone(id, tone string) {
	tone = strings.TrimSpace(tone)
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil || (row.Tone != nil && *row.Tone == tone) {
		m.closeChatEdit()
		return
	}
	m.chatUpdate(id, map[string]any{"tone": tone}, m.closeChatEdit)
}

func (m *model) syncChatPick() {
	id := m.Selected.Peek()
	pick := ""
	if id == "lark" || id == "weixin" {
		if row := chatRow(m.Chats.Peek().Rows, id); row != nil {
			pick = row.BotTaskID
		}
	}
	if m.ChatBotPick.Peek() != pick {
		m.ChatBotPick.Set(pick)
	}
}
