package chat

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestShiftEnterInsertsNewline(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	m.applyRead(historyOf(textMessage("user", 0, "hi")))
	sent := make(chan string, 1)
	m.sendOnce = func(taskID, text, once string) (bridge.SendReply, error) {
		sent <- text
		return bridge.SendReply{Delivered: true}, nil
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatal(err)
	}
	tt.Type("一行")
	tt.Key(ui.Shift, ui.KeyEnter)
	if got := m.Draft.Peek(); got != "一行\n" {
		t.Fatalf("draft after Shift+Enter = %q, want newline retained", got)
	}
	select {
	case got := <-sent:
		t.Fatalf("Shift+Enter sent %q", got)
	default:
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}
