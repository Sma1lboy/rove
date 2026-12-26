package chat

import (
	"context"
	"sync"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestComposerAnswersOpenQuestionAndHoldsWhenItChanges(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	app.Conn.Set(state.Conn{Status: state.Open})
	m := New(app)
	posts := make(chan func(), 64)
	m.post = func(fn func()) { posts <- fn }
	mu := &sync.Mutex{}
	var sent []map[string]any
	var controls []map[string]any
	m.request = func(_ context.Context, op string, args any, out any) error {
		switch op {
		case "output.read":
			if r, ok := out.(*bridge.TranscriptRead); ok {
				*r = historyOf(textMessage("assistant", 0, "hi"))
			}
		case "tab.send":
			am, _ := args.(map[string]any)
			cp := map[string]any{}
			for k, v := range am {
				cp[k] = v
			}
			mu.Lock()
			sent = append(sent, cp)
			mu.Unlock()
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Delivered: true}
			}
		case "live.control":
			am, _ := args.(map[string]any)
			cp := map[string]any{}
			for k, v := range am {
				cp[k] = v
			}
			mu.Lock()
			controls = append(controls, cp)
			mu.Unlock()
		default:
		}
		return nil
	}
	asked := func(id string, question bool) *bridge.LiveState {
		return &bridge.LiveState{Ask: &bridge.LiveAsk{
			ID: id, Question: question,
			Options: []bridge.LiveOption{{Key: "allow", Label: "Allow"}},
		}}
	}
	sends := func() []map[string]any {
		mu.Lock()
		defer mu.Unlock()
		return append([]map[string]any(nil), sent...)
	}
	m.Select("t1")
	runPosts(t, posts, func() bool { return m.Status.Peek() == StatusReady }, "session ready")
	s := m.current()
	m.applyLiveState(s, asked("ask-1", true), 1)
	m.publish(s)

	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatalf("composer focus: %v", err)
	}
	tt.Type("answer one")
	tt.Key(0, ui.KeyEnter)
	runPosts(t, posts, func() bool { return len(sends()) == 1 && !m.Sending.Peek() }, "first question answer")
	if got := sends()[0]["ask"]; got != "ask-1" {
		t.Fatalf("first answer ask = %v, want ask-1", got)
	}

	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatalf("composer refocus: %v", err)
	}
	tt.Type("answer two")
	m.applyLiveState(s, asked("ask-2", true), 2)
	m.publish(s)
	tt.Frame()
	tt.Key(0, ui.KeyEnter)
	tt.Frame()
	if len(sends()) != 1 {
		t.Fatalf("held press sent: %v", sends())
	}
	if got := m.Draft.Peek(); got != "answer two" {
		t.Fatalf("draft after held press = %q", got)
	}
	if !m.QuestionMoved.Peek() || !tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("question moved hint missing: moved=%v texts=%q", m.QuestionMoved.Peek(), tt.Texts())
	}
	tt.Key(0, ui.KeyEnter)
	runPosts(t, posts, func() bool { return len(sends()) == 2 && !m.Sending.Peek() }, "second press answer")
	if got := sends()[1]["ask"]; got != "ask-2" {
		t.Fatalf("second press ask = %v, want ask-2", got)
	}
	tt.Frame()
	if m.QuestionMoved.Peek() || tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("question moved hint stayed after send: %q", tt.Texts())
	}

	m.applyLiveState(s, asked("approval-1", false), 3)
	m.publish(s)
	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatalf("composer refocus approval: %v", err)
	}
	tt.Type("please approve")
	tt.Key(0, ui.KeyEnter)
	runPosts(t, posts, func() bool { return len(sends()) == 3 && !m.Sending.Peek() }, "approval message")
	if _, ok := sends()[2]["ask"]; ok {
		t.Fatalf("approval message carried ask: %v", sends()[2])
	}
	mu.Lock()
	ctrlCount := len(controls)
	mu.Unlock()
	if ctrlCount != 0 {
		t.Fatalf("typing answered approval via live.control: %v", controls)
	}
	tt.Frame()
	if m.QuestionMoved.Peek() || tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("approval message showed question-moved hint: %q", tt.Texts())
	}
}

func TestQuestionMovedHintRendersInComposer(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("hint shown before question moved: %q", tt.Texts())
	}
	m.QuestionMoved.Set(true)
	tt.Frame()
	if !tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("hint missing when question moved: %q", tt.Texts())
	}
	m.QuestionMoved.Set(false)
	tt.Frame()
	if tt.HasText(i18n.T("chat.questionChanged")) {
		t.Fatalf("hint stayed after reset: %q", tt.Texts())
	}
}
