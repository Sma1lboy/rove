package chat

import (
	"slices"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/feature/chat/rich"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (m *Model) newRich() *rich.View {
	return rich.New(rich.Env{
		App: m.app, Post: m.dispatch, SendText: m.SendText,
		Slides: m.slides, OpenFile: m.openLinkedFile,
		OpenLocal: func(url string) bool {
			return m.registry != nil && m.registry.OpenURL(m.app, m.turnFor(nil).TaskID, url)
		},
	})
}

// turnFor says whose reply a row is; a nil entry is the turn being written.
func (m *Model) turnFor(e *Entry) rich.Turn {
	turn := rich.NewTurn(m.taskID, m.tabID)
	if s := m.current(); s != nil {
		turn.TaskID = s.id
		if turn.TabID = s.tabID; turn.TabID == "" {
			turn.TabID = s.liveTabID
		}
	}
	if e == nil {
		return turn
	}
	turn.Key = e.Key
	turn.Open = func() bool {
		s := m.current()
		if s == nil {
			return false
		}
		after := s.entries[slices.Index(s.entries, e)+1:]
		return !slices.ContainsFunc(after, func(x *Entry) bool { return x.Role == "user" })
	}
	return turn
}

// slides lists the pictures of the shown session in reading order.
func (m *Model) slides(string) []feature.Attachment {
	s := m.current()
	if s == nil {
		return nil
	}
	var out []feature.Attachment
	for _, e := range s.entries {
		if e.Role == "assistant" {
			out = append(out, rich.TextImages(e.Text.Peek())...)
		}
		out = append(out, e.Attachments...)
	}
	return out
}

// openLinkedFile opens a file of the shown session, or else of the session with
// the closest root; a path under none of them is copied.
func (m *Model) openLinkedFile(path string) {
	taskID, rel := "", ""
	for _, task := range m.app.Tasks.Peek() {
		root := task.Workspace
		if root == "" {
			root = task.Repo
		}
		under, ok := strings.CutPrefix(path, strings.TrimSuffix(root, "/")+"/")
		if root == "" || !ok {
			continue
		}
		current := task.ID == m.turnFor(nil).TaskID
		if current || taskID == "" || len(under) < len(rel) {
			taskID, rel = task.ID, under
		}
		if current {
			break
		}
	}
	if taskID != "" && m.registry != nil && m.registry.OpenFile(m.app, taskID, rel) {
		return
	}
	if m.ctx != nil {
		m.ctx.WriteClipboard(path)
		kit.Toast(m.ctx, "success", strings.ReplaceAll(i18n.Peek("chatrich.pathCopied"), "{path}", path))
	}
}

func chatDialogs(app *state.App, m *Model) {
	m.rich.Dialogs()
	m.rewindDialog(app)
}
