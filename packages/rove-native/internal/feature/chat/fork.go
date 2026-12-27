package chat

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type forkReply struct {
	TaskID       string       `json:"taskId"`
	TabID        string       `json:"tabId"`
	Files        string       `json:"files"`
	Large        *rewindLarge `json:"large"`
	Conversation rewindPart   `json:"conversation"`
	Started      bool         `json:"started"`
	Reason       string       `json:"reason"`
}

func forkErrorText(err error) string {
	switch kit.ErrorCode(err) {
	case "NOT_CONNECTED", "MACHINE_NO_ANSWER":
		return i18n.Peek("rewind.forkUnsure")
	case "TASK_BUSY":
		return i18n.Peek("rewind.forkBusy")
	case "ENGINE_UNSUPPORTED", "EARLIER_ENGINE":
		return i18n.Peek("rewind.forkCannot")
	}
	return rewindErrorText(err)
}

func forkNote(reply forkReply) string {
	notes := []string{i18n.Peek("rewind.forked")}
	if !reply.Conversation.Available {
		notes = append(notes, i18n.Peek("rewind.forkEmpty"))
	}
	switch reply.Files {
	case "now":
		notes = append(notes, i18n.Peek("rewind.forkNow"))
	case "shared":
		notes = append(notes, i18n.Peek("rewind.forkShared"))
	}
	if reply.Large != nil {
		notes = append(notes, fmt.Sprintf(i18n.Peek("rewind.forkLarge"), largeNames(reply.Large)))
	}
	return strings.Join(notes, " ")
}

func (m *Model) ForkEntry(e *Entry) {
	s := m.current()
	if s == nil || e == nil || e.ForkRef == nil || e.ForkRef.Peek() == "" {
		return
	}
	tabID, ok := m.ownTab(s)
	if !ok {
		return
	}
	ref, own := e.ForkRef.Peek(), e.Role == "user"
	said := saidMessage{text: e.Text.Peek(), files: slices.Clone(e.Attachments)}
	which := fmt.Sprintf("%s %s %s %t", s.id, tabID, ref, own)
	st := m.Rewind
	if st.forking[which] {
		return
	}
	st.forking[which] = true
	args := map[string]any{"taskId": s.id, "tabId": tabID, "message": ref}
	if !own {
		args["through"] = true
	}
	m.note("chat-fork", i18n.Peek("rewind.forking"), "", 0)
	go func() {
		// No deadline: a fork that lands after we gave up would be made twice on retry.
		var reply forkReply
		err := m.do(context.Background(), "chat.fork", args, &reply)
		m.dispatch(func() {
			delete(st.forking, which)
			if err != nil {
				m.note("chat-fork", forkErrorText(err), "error", 0)
				return
			}
			if reply.TaskID == "" {
				return
			}
			if own {
				m.backInComposer(m.sessionFor(reply.TaskID, reply.TabID), nil, &said)
			}
			m.app.RefreshTasks()
			m.app.Select(reply.TaskID)
			m.app.SetBootTab(reply.TaskID, reply.TabID)
			if reply.Started {
				m.note("chat-fork", forkNote(reply), "info", 0)
			} else {
				m.note("chat-fork", fmt.Sprintf(i18n.Peek("rewind.forkNotStarted"), reply.Reason), "error", 0)
			}
		})
	}()
}
