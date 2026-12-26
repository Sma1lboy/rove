package files

import (
	"fmt"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func (m *Model) toast(msg string) {
	if m.ctx != nil {
		m.ctx.Toast(msg)
	}
}

func (m *Model) toastAction(msg, label string, fn func()) {
	if m.ctx != nil {
		m.ctx.ToastAction(msg, label, fn)
	}
}

func (m *Model) stateTask(id string) (state.Task, bool) {
	for _, t := range m.app.Payload.Peek().Tasks {
		if t.ID == id {
			return t, true
		}
	}
	return state.Task{}, false
}

func (m *Model) taskTabs(taskID string) []state.Tab {
	var reply struct {
		TabsByTask map[string][]state.Tab `json:"tabsByTask"`
	}
	if m.do("tasks.tabs", map[string]any{"taskIds": []string{taskID}}, &reply) != nil {
		return nil
	}
	return reply.TabsByTask[taskID]
}

func (m *Model) engineTarget(taskID string) func() map[string]any {
	tab := m.app.BootTab(taskID)
	return func() map[string]any {
		args := map[string]any{"taskId": taskID}
		if tab == "" {
			return args
		}
		for _, t := range m.taskTabs(taskID) {
			if t.ID == tab && t.Kind == "engine" {
				args["tabId"] = tab
			}
		}
		return args
	}
}

func (m *Model) askText(s *session, text string) {
	if composerHandle.Insert != nil && composerHandle.TaskID != nil && composerHandle.TaskID() == s.id {
		composerHandle.Insert(text)
		if composerHandle.Focus != nil {
			composerHandle.Focus()
		}
		return
	}
	id := s.id
	target := m.engineTarget(id)
	var reply struct {
		Pasted bool   `json:"pasted"`
		Reason string `json:"reason"`
	}
	found := false
	m.async(func() error {
		args := target()
		if args["tabId"] == nil {
			for _, t := range m.taskTabs(id) {
				if t.Kind == "engine" {
					args["tabId"] = t.ID
					break
				}
			}
		}
		if args["tabId"] == nil {
			return nil
		}
		found = true
		args["text"] = text
		return m.do("term.paste", args, &reply)
	}, func(err error) {
		if err == nil && found && reply.Pasted {
			return
		}
		why := i18n.Peek("files.quoteNotReady")
		switch {
		case err != nil:
			why = errorText(err)
		case !found:
			why = i18n.Peek("files.mentionNoEngine")
		case reply.Reason == "no-agent":
			why = i18n.Peek("files.quoteNoAgent")
		}
		m.copyText(text)
		s.fileNotice, s.fileNoticeErr = fmt.Sprintf(i18n.Peek("files.quoteKept"), why), true
		m.bump(s)
	})
}
