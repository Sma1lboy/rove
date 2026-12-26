package chat

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func textMessage(role string, index int, text string) bridge.RawMessage {
	return bridge.RawMessage{
		Role:   role,
		Index:  new(index),
		Blocks: []bridge.RawBlock{{Type: "text", Text: text}},
	}
}

func historyOf(messages ...bridge.RawMessage) bridge.TranscriptRead {
	return bridge.TranscriptRead{
		Source:  "history",
		History: &bridge.History{Messages: messages, FirstIndex: 0},
	}
}

func testApp() *state.App {
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	app.StateDir = ""
	return app
}

func TestInsertTextForTargetsOriginalSessionDraft(t *testing.T) {
	app := testApp()
	m := New(app)
	m.taskID = "t2"
	m.SetDraftFor("t2", "keep current")
	m.InsertTextFor("t1", "Picked element on http://localhost:47998\n")
	if got := m.DraftFor("t1"); got != "Picked element on http://localhost:47998\n" {
		t.Fatalf("background draft = %q", got)
	}
	if got := m.DraftFor("t2"); got != "keep current" {
		t.Fatalf("current session draft changed: %q", got)
	}
	if got := m.Draft.Peek(); got != "keep current" {
		t.Fatalf("visible draft changed: %q", got)
	}
	m.taskID = "t1"
	m.Draft.Set(m.DraftFor("t1"))
	m.InsertTextFor("t1", "more")
	if got := m.DraftFor("t1"); got != "Picked element on http://localhost:47998\nmore" {
		t.Fatalf("current session insert = %q", got)
	}
}

func TestInsertTextForTabTargetsOriginalTabDraft(t *testing.T) {
	app := testApp()
	m := New(app)
	m.taskID, m.tabID = "t2", "tab-2"
	current := m.sessionFor("t2", "tab-2")
	current.draft = "keep current"
	target := m.sessionFor("t1", "tab-1")
	m.InsertTextForTab("t1", "tab-1", "Picked element\n")
	if target.draft != "Picked element\n" {
		t.Fatalf("background tab draft = %q", target.draft)
	}
	if current.draft != "keep current" {
		t.Fatalf("current tab draft changed: %q", current.draft)
	}
	m.AddAttachmentForTab("t1", "tab-1", feature.Attachment{Name: "element.png", Path: "/tmp/e.png", Kind: "image"})
	if len(target.attachments) != 1 || target.attachments[0].Name != "element.png" {
		t.Fatalf("background tab attachments = %+v", target.attachments)
	}
	if len(current.attachments) != 0 {
		t.Fatalf("current tab attachments changed: %+v", current.attachments)
	}
}

func TestComposerHiddenForEngineLessShellSession(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("shell")
	m := New(app)
	m.taskID = "shell"
	m.applyRead(historyOf(textMessage("assistant", 0, "hello")))
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	app.Tasks.Set([]bridge.TaskRow{{ID: "shell", Title: "bash", Kind: "shell"}})
	tt.Frame()
	if tt.HasText(i18n.T("chat.placeholder")) {
		t.Fatalf("engine-less task rendered composer: %q", tt.Texts())
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "shell", Title: "bash", Kind: "shell", Engine: &bridge.Engine{ID: "", Name: "generic"}}})
	tt.Frame()
	if tt.HasText(i18n.T("chat.placeholder")) || tt.HasText("generic") {
		t.Fatalf("generic-engine task rendered composer: %q", tt.Texts())
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "shell", Title: "bash", Engine: &bridge.Engine{ID: "claude", Name: "Claude Code"}}})
	tt.Frame()
	if !tt.HasText(i18n.T("chat.placeholder")) {
		t.Fatalf("agent task missing composer: %q", tt.Texts())
	}
}

func TestTranscriptMergeStreamingAndTools(t *testing.T) {
	tr := NewTranscript()
	tr.Merge([]bridge.RawMessage{textMessage("user", 0, "hello")}, 0)
	tr.Merge([]bridge.RawMessage{{
		Role:  "assistant",
		Index: new(1),
		Blocks: []bridge.RawBlock{
			{Type: "tool_call", CallID: "c1", Name: "Bash", Input: json.RawMessage(`{"command":"git status"}`)},
			{Type: "tool_call", CallID: "c2", Name: "Read", Input: json.RawMessage(`{"file_path":"/tmp/very/long/path/main.go"}`)},
		},
	}}, 1)
	tr.Merge([]bridge.RawMessage{textMessage("assistant", 2, "Hel")}, 2)
	tr.Merge([]bridge.RawMessage{textMessage("assistant", 2, "Hello world")}, 2)
	tr.Merge([]bridge.RawMessage{{
		Role:   "user",
		Index:  new(3),
		Blocks: []bridge.RawBlock{{Type: "tool_result", CallID: "c1", IsError: true}},
	}}, 3)

	entries := tr.Entries()
	if len(entries) != 3 {
		t.Fatalf("entries = %d, want 3 (empty tool result message skipped)", len(entries))
	}
	if entries[0].Role != "user" || entries[0].Text != "hello" {
		t.Fatalf("entry 0 = %+v", entries[0])
	}
	if len(entries[1].Tools) != 2 || entries[1].Tools[0].Summary != "git status" || entries[1].Tools[1].Summary != "/tmp/very/long/path/main.go" {
		t.Fatalf("tools = %+v", entries[1].Tools)
	}
	if !entries[1].Tools[0].Failed || entries[1].Tools[1].Failed {
		t.Fatalf("tool failed flags = %+v", entries[1].Tools)
	}
	if entries[2].Index != 2 || entries[2].Text != "Hello world" {
		t.Fatalf("tail entry = %+v", entries[2])
	}

	older := NewTranscript()
	older.Merge([]bridge.RawMessage{
		textMessage("user", 5, "five"),
		textMessage("assistant", 6, "six"),
	}, 5)
	older.Merge([]bridge.RawMessage{textMessage("user", 3, "three")}, 3)
	got := older.Entries()
	if len(got) != 3 || got[0].Text != "three" || got[1].Text != "five" || got[2].Text != "six" {
		t.Fatalf("merged older page order = %+v", got)
	}
}

func TestChatStreamingTailUpdatesInPlace(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	m.applyRead(historyOf(textMessage("assistant", 0, "Hel")))
	tt.Frame()
	tt.Frame()
	if !tt.HasText("Hel") {
		t.Fatalf("texts = %q", tt.Texts())
	}
	before := tt.Stats()
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("assistant", 0, "Hello **world**")}, FirstIndex: 0},
	})
	tt.Frame()
	if !tt.HasText("world") {
		t.Fatalf("streamed text missing: %q", tt.Texts())
	}
	if d := tt.Stats().Made - before.Made; d > 2 {
		t.Errorf("tail update made %d nodes, want the row updated in place", d)
	}
	e := m.current().byIndex[0]
	if e == nil || e.Done.Peek() {
		t.Fatal("streaming tail should be unfinished right after it grew")
	}
	tt.Advance(600 * time.Millisecond)
	if !e.Done.Peek() {
		t.Fatal("tail did not settle after the quiet window")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

var messageRe = regexp.MustCompile(`Message (\d+)`)

func visibleMessages(texts []string) (minV, maxV int, found bool) {
	for _, text := range texts {
		m := messageRe.FindStringSubmatch(text)
		if m == nil {
			continue
		}
		n, _ := strconv.Atoi(m[1])
		if !found || n < minV {
			minV = n
		}
		if !found || n > maxV {
			maxV = n
		}
		found = true
	}
	return
}

func TestChatVirtualScrollFollowsAndKeepsPlace(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	const total = 1200
	msgs := make([]bridge.RawMessage, 0, total)
	for i := range total {
		role := "assistant"
		if i%2 == 1 {
			role = "user"
		}
		msgs = append(msgs, textMessage(role, i, fmt.Sprintf("Message %d", i)))
	}
	m.applyRead(historyOf(msgs...))
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	if made := tt.Stats().Made; made > 800 {
		t.Errorf("first frame made %d nodes for %d messages, want virtualized", made, total)
	}
	if !tt.HasText(fmt.Sprintf("Message %d", total-1)) {
		t.Fatalf("not at the end: %q", tt.Texts())
	}

	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("assistant", total, fmt.Sprintf("Message %d", total))}, FirstIndex: total},
	})
	tt.Frame()
	if !tt.HasText(fmt.Sprintf("Message %d", total)) {
		t.Fatalf("at-end reader was not followed to the new message: %q", tt.Texts())
	}

	tt.Scroll(ui.Point{X: 450, Y: 320}, 0, -1400)
	startMin, _, ok := visibleMessages(tt.Texts())
	if !ok || startMin >= total-2 {
		t.Fatalf("scroll did not move up: min=%d ok=%v texts=%q", startMin, ok, tailTexts(tt.Texts()))
	}
	next := total + 1
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("assistant", next, fmt.Sprintf("Message %d", next))}, FirstIndex: next},
	})
	tt.Frame()
	if tt.HasText(fmt.Sprintf("Message %d", next)) {
		t.Fatalf("scrolled-up reader was pulled to the end: %q", tailTexts(tt.Texts()))
	}
	minAfter, _, _ := visibleMessages(tt.Texts())
	if minAfter != startMin {
		t.Errorf("scrolled-up reader moved: first visible %d -> %d", startMin, minAfter)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

func tailTexts(texts []string) []string {
	if len(texts) > 12 {
		texts = texts[len(texts)-12:]
	}
	return texts
}

func TestComposerIMEEntersDoNotSend(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	m.applyRead(historyOf(textMessage("user", 0, "hi")))
	sent := make(chan string, 4)
	m.sendOnce = func(taskID, text, once string) (bridge.SendReply, error) {
		sent <- text
		return bridge.SendReply{Delivered: true}, nil
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatal(err)
	}
	tt.Type("你好")
	if m.Draft.Peek() != "你好" {
		t.Fatalf("draft = %q", m.Draft.Peek())
	}
	tt.Compose("nihao", 3)
	tt.Key(0, ui.KeyEnter)
	select {
	case got := <-sent:
		t.Fatalf("Enter while composing sent %q", got)
	default:
	}
	if m.Draft.Peek() != "你好" || m.Sending.Peek() {
		t.Fatalf("Enter while composing changed draft %q sending %v", m.Draft.Peek(), m.Sending.Peek())
	}
	tt.Compose("", 0)
	tt.Key(0, ui.KeyEnter)
	if m.Draft.Peek() != "" {
		t.Fatalf("Enter after composing left draft %q", m.Draft.Peek())
	}
	select {
	case got := <-sent:
		if got != "你好" {
			t.Fatalf("sent %q, want 你好", got)
		}
	case <-time.After(time.Second):
		t.Fatal("Enter after composing did not send")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if !strings.Contains(strings.Join(tt.Texts(), " "), "你好") {
		t.Log("sent bubble appears after transcript update")
	}
}
