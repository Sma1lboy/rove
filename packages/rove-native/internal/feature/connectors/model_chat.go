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
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	go func() {
		var raw json.RawMessage
		err := m.call("connectors.chatConnect", map[string]any{"id": id}, &raw, 30*time.Second)
		notice := ""
		if err == nil {
			var out struct {
				OK      *bool  `json:"ok"`
				Message string `json:"message"`
			}
			_ = json.Unmarshal(raw, &out)
			if out.OK != nil && !*out.OK {
				notice = out.Message
			}
		}
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
					return
				}
				v.Error = ""
				v.Notice = notice
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatDisconnect(id string) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.DisconnectID = "" })
	go func() {
		err := m.outcome("connectors.chatDisconnect", map[string]any{"id": id}, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				v.DisconnectID = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatUpdate(id string, args map[string]any) {
	if m.Chats.Peek().BusyID != "" {
		return
	}
	payload := map[string]any{"id": id}
	for k, v := range args {
		payload[k] = v
	}
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	go func() {
		err := m.outcome("connectors.chatUpdate", payload, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = kit.ErrorText(err)
				}
			})
			m.loadChats()
		})
	}()
}

func (m *model) chatMove(id, toTask, toName, chatName string, release bool) {
	if release {
		m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
		m.BotConfirm.Set(nil)
		go func() {
			err := m.outcome("connectors.chatUpdate", map[string]any{"id": id, "botTaskId": nil}, 20*time.Second)
			m.ui(func() {
				m.updateChats(func(v *chatView) {
					v.BusyID = ""
					if err != nil {
						v.Error = fillT("connectors.chatHandoffFailed", "error", kit.ErrorText(err))
						return
					}
					v.Notice = fillT("connectors.chatReleased", "name", chatName)
				})
				m.loadChats()
			})
		}()
		return
	}
	m.ChatEditing.Set("")
	m.updateChats(func(v *chatView) { v.BusyID = id; v.Error = ""; v.Notice = "" })
	m.BotConfirm.Set(nil)
	go func() {
		err := m.outcome("connectors.chatUpdate", map[string]any{"id": id, "botTaskId": toTask}, 20*time.Second)
		m.ui(func() {
			m.updateChats(func(v *chatView) {
				v.BusyID = ""
				if err != nil {
					v.Error = fillT("connectors.chatHandoffFailed", "error", kit.ErrorText(err))
					return
				}
				v.Notice = fillT("connectors.chatMoved", "name", chatName, "to", toName)
			})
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
	if row == nil || (row.BotTaskID == taskID) {
		return
	}
	nameKey := "connectors.larkName"
	if id == "weixin" {
		nameKey = "connectors.weixinName"
	}
	chatName := i18n.Peek(nameKey)
	if row.BotTaskID == "" && taskID != "" {
		m.chatMove(id, taskID, m.botName(taskID), chatName, false)
		return
	}
	confirm := &chatBotConfirm{
		ChatID:   id,
		ChatName: chatName,
		FromTask: row.BotTaskID,
		FromName: row.BotName,
		ToTask:   taskID,
		Release:  taskID == "",
	}
	if confirm.FromName == "" && row.BotTaskID != "" {
		confirm.FromName = m.botName(row.BotTaskID)
	}
	if taskID != "" {
		confirm.ToName = m.botName(taskID)
	}
	m.BotConfirm.Set(confirm)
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
			m.ChatEditing.Set("")
			m.ChatAllowDraft.Set("")
			return
		}
	}
	next := append(append([]string(nil), row.Allow...), value)
	m.ChatEditing.Set("")
	m.ChatAllowDraft.Set("")
	m.chatUpdate(id, map[string]any{"allow": next})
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
	m.chatUpdate(id, map[string]any{"allow": next})
}

func (m *model) chatSetTone(id, tone string) {
	tone = strings.TrimSpace(tone)
	row := chatRow(m.Chats.Peek().Rows, id)
	if row == nil || (row.Tone != nil && *row.Tone == tone) {
		m.ChatEditing.Set("")
		return
	}
	m.ChatEditing.Set("")
	m.chatUpdate(id, map[string]any{"tone": tone})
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
