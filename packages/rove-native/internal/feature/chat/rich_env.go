package chat

import (
	"slices"

	"rove-native/internal/feature"
	"rove-native/internal/feature/chat/rich"
	"rove-native/internal/state"
)

func (m *Model) newRich() *rich.View {
	return rich.New(rich.Env{
		App: m.app, Post: m.dispatch, SendText: m.SendText,
		Slides: m.slides,
	})
}

// turnFor says whose reply a row is; a nil entry is the turn being written.
func (m *Model) turnFor(e *Entry) rich.Turn {
	turn := rich.Turn{Key: "live", TaskID: m.taskID, TabID: m.tabID}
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

func chatDialogs(app *state.App, m *Model) {
	m.rich.Dialogs()
	m.rewindDialog(app)
}
