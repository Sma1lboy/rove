package chat

import (
	"regexp"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const jumpFlash = 2500 * time.Millisecond

// Jump names one message a search hit points at. SessionID is set when it was
// said in an earlier conversation of the task.
type Jump struct {
	TaskID    string
	TabID     string
	SessionID string
	Role      string
	At        string
	Snippet   string
}

type pendingJump struct {
	Jump
	reloaded bool
}

func init() {
	i18n.Register("earlier", map[string]string{
		"earlier.label":      "更早的对话",
		"earlier.shown":      "这是更早的一段对话。",
		"earlier.back":       "回到当前对话",
		"earlier.hitMissing": "这里显示的对话里没有那条消息，它可能在更早的对话或别的标签页里。",
	}, map[string]string{
		"earlier.label":      "Earlier conversation",
		"earlier.shown":      "This is an earlier conversation.",
		"earlier.back":       "Back to the current one",
		"earlier.hitMissing": "That message isn't in the conversation shown here. It may be from an earlier one or another tab.",
	})
}

// OpenAt shows the conversation holding j and highlights the message once it is loaded.
func OpenAt(app *state.App, r *feature.Registry, j Jump) {
	m := modelFor(app, r)
	m.jump = &pendingJump{Jump: j}
	m.past = nil
	if j.SessionID != "" {
		m.past = &session{id: j.TaskID, past: j.SessionID, transcript: NewTranscript(), byIndex: map[int]*Entry{}}
		m.pastTab = j.TabID
		m.startLoad(m.past)
	}
	if real := m.current(); real != nil {
		m.publish(real)
	}
	app.Post(m.stepJump)
}

// shown is the conversation on screen: the earlier one when it is open, else the current tab's.
func (m *Model) shown() *session {
	if m.past != nil && m.past.id == m.taskID {
		return m.past
	}
	return m.current()
}

func (m *Model) leavePast() {
	if m.past == nil {
		return
	}
	m.past, m.jump = nil, nil
	if real := m.current(); real != nil {
		m.publish(real)
	}
}

func (m *Model) leavePastOnSwitch(taskID, tabID string) {
	if m.past == nil || m.taskID != m.past.id {
		return
	}
	// A jump still pending may move to the agent's tab before it lands.
	if taskID != m.past.id || (m.jump == nil && tabID != m.tabID && tabID != m.pastTab) {
		m.past, m.jump = nil, nil
	}
}

func (m *Model) stepJump() {
	j := m.jump
	if j == nil || m.taskID != j.TaskID {
		return
	}
	v := m.shown()
	if v == nil || v.past != j.SessionID || (v.past == "" && j.TabID != "" && m.tabID != j.TabID) || v.loadingOlder {
		return
	}
	switch v.status {
	case StatusReady:
	case StatusTerminal, StatusEmpty:
		m.missJump()
		return
	default:
		return
	}
	entries := v.entries
	if index := locateJump(entries, j.Jump); index >= 0 {
		m.jump = nil
		m.flash(entries[index].Key, index)
		return
	}
	if v.older != "" && (len(entries) == 0 || !timeBefore(entries[0].Timestamp, j.At)) {
		if !v.olderStalled {
			m.LoadOlder()
		}
		return
	}
	if v.past == "" && !j.reloaded && len(entries) > 0 && timeBefore(entries[len(entries)-1].Timestamp, j.At) {
		j.reloaded = true
		m.Retry()
		return
	}
	m.missJump()
}

func (m *Model) missJump() {
	m.jump = nil
	kit.Toast(m.ctx, "", i18n.Peek("earlier.hitMissing"))
}

func (m *Model) flash(key string, index int) {
	ss := searchFor(m)
	ss.focus.Set(key)
	ss.scrollIndex.Set(index)
	m.after(jumpFlash, func() {
		if ss.focus.Peek() == key {
			ss.focus.Set("")
		}
	})
}

func timeBefore(a, b string) bool {
	x, errA := time.Parse(time.RFC3339Nano, a)
	y, errB := time.Parse(time.RFC3339Nano, b)
	return errA == nil && errB == nil && x.Before(y)
}

var (
	jumpMarks  = regexp.MustCompile("[*_`]+")
	jumpSpaces = regexp.MustCompile(`[…\s]+`)
)

func plainText(text string) string {
	return strings.ToLower(strings.TrimSpace(jumpSpaces.ReplaceAllString(jumpMarks.ReplaceAllString(text, ""), " ")))
}

func locateJump(entries []*Entry, j Jump) int {
	for i, e := range entries {
		if e.Timestamp == j.At && e.Role == j.Role {
			return i
		}
	}
	var said []string
	for _, piece := range strings.Split(j.Snippet, "…") {
		if p := plainText(piece); p != "" {
			said = append(said, p)
		}
	}
	if len(said) == 0 {
		return -1
	}
next:
	for i, e := range entries {
		if e.Role != j.Role {
			continue
		}
		text := plainText(e.Text.Peek())
		for _, piece := range said {
			if !strings.Contains(text, piece) {
				continue next
			}
		}
		return i
	}
	return -1
}

func pastBanner(app *state.App, m *Model) {
	ui.Show(m.Past.Get, func() {
		ui.Row().Key("chat-earlier").Style(
			s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.Align(s.Center), s.Justify(s.Center), s.Wrap(true),
		).Children(func() {
			ui.Text(func() string { return i18n.T("earlier.shown") }).Style(
				s.FontSize(bodySize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			kit.Button(app, kit.ButtonProps{Key: "chat-earlier-back", Label: func() string { return i18n.T("earlier.back") }, OnClick: m.leavePast})
		})
	}, func() {})
}
