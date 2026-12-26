package chat

import (
	"context"
	"fmt"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

type forkTaskReply struct {
	TaskID  string `json:"taskId"`
	TabID   string `json:"tabId"`
	Started bool   `json:"started"`
	Reason  string `json:"reason"`
}

func (m *Model) ForkEntry(e *Entry) {
	if e == nil || e.ForkRef == nil || m.Forking.Peek() {
		return
	}
	ref := e.ForkRef.Peek()
	if ref == "" {
		return
	}
	s := m.current()
	if s == nil {
		return
	}
	args := map[string]any{"taskId": m.taskID, "tabId": s.tabID, "message": ref}
	if e.Role == "assistant" {
		args["through"] = true
	}
	m.Forking.Set(true)
	m.chatToast(i18n.Peek("chat.forking"), "")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply forkTaskReply
		err := m.do(ctx, "chat.fork", args, &reply)
		m.app.Post(func() {
			m.Forking.Set(false)
			if err != nil {
				m.chatToast(fmt.Sprintf(i18n.Peek("chat.forkFailed"), err.Error()), "error")
				return
			}
			if !reply.Started {
				m.chatToast(fmt.Sprintf(i18n.Peek("chat.forkNotStarted"), reply.Reason), "error")
			}
			m.app.RefreshTasks()
			if reply.TaskID != "" {
				m.app.Select(reply.TaskID)
			}
		})
	}()
}

func (m *Model) chatToast(title, typ string) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: "chat-fork", Type: typ, Title: title})
}
