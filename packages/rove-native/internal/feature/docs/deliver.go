package docs

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature/workspace"
	"rove-native/internal/kit"
)

func (m *Model) addToMessage(taskID, text string, inline bool, done func()) {
	if done == nil {
		done = func() {}
	}
	if _, chatting, _ := workspace.ChatToggle(m.app); m.app.Selected.Peek() == taskID && chatting() {
		if r := m.registry; r == nil || !r.InsertComposerFor(taskID, text, inline) {
			m.notify(trPeek("docs.noInput"))
			return
		}
		if inline {
			m.notify(trPeek("docs.quoted"))
		}
		done()
		return
	}
	tab := workspace.CurrentTab(m.app, taskID)
	if tab == "" {
		tab = firstEngineTab(m.app, taskID)
	}
	tabID, leafID, _ := strings.Cut(tab, "::")
	for _, task := range m.app.Tasks.Peek() {
		if task.ID == taskID && task.RowStatus != nil && task.RowStatus.Kind == "needs-input" {
			m.keepText(text, trPeek("docs.quoteAtMenu"))
			return
		}
	}
	args := map[string]any{"taskId": taskID, "tabId": tabID, "text": text}
	if leafID != "" {
		args["leafId"] = leafID
	}
	go func() {
		var reply struct {
			Pasted bool   `json:"pasted"`
			Reason string `json:"reason"`
		}
		err := kit.Call(m.app, callTimeout, "term.paste", args, &reply)
		m.app.Post(func() {
			switch {
			case err != nil:
				m.keepText(text, docErrorText(err))
			case reply.Pasted:
				done()
			case reply.Reason == "no-agent":
				m.keepText(text, trPeek("docs.quoteNoAgent"))
			default:
				m.keepText(text, trPeek("docs.quoteNotReady"))
			}
		})
	}()
}

func (m *Model) keepText(text, why string) {
	c := m.ctx
	if c == nil {
		c = ui.Current()
	}
	if c == nil {
		m.notify(why)
		return
	}
	c.Clipboard().SetText(text)
	m.notify(fill(trPeek("docs.quoteKept"), "why", why))
}
