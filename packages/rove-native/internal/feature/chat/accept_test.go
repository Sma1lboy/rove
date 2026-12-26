package chat

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func waitCh[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(2 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
		var zero T
		return zero
	}
}

func TestSendFailureStaysInOriginatingSessionBubble(t *testing.T) {
	app := testApp()
	m := New(app)
	m.Select("a")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	m.Draft.Set("hello a")
	m.Select("b")
	m.applyRead(historyOf())
	m.Draft.Set("draft b")

	entered := make(chan struct{})
	release := make(chan struct{})
	done := make(chan struct{}, 1)
	m.post = func(fn func()) {
		fn()
		select {
		case done <- struct{}{}:
		default:
		}
	}
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		close(entered)
		<-release
		return bridge.SendReply{}, errors.New("connection lost")
	}
	m.Select("a")
	app.Conn.Set(state.Conn{Status: state.Open})
	m.Send()
	waitCh(t, entered, "send to start")
	m.Select("b")
	if m.Sending.Peek() {
		t.Fatal("b shows a's sending state")
	}
	for _, e := range m.Entries.Peek() {
		if e.Pending {
			t.Fatal("a's pending bubble leaked into b")
		}
	}
	close(release)
	waitCh(t, done, "send callback")

	if got := m.Draft.Peek(); got != "draft b" {
		t.Fatalf("b draft changed to %q after a's send failed", got)
	}
	m.Select("a")
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("a draft = %q after failed send, want empty", got)
	}
	if m.Sending.Peek() {
		t.Fatal("a is still marked sending after failure")
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed || entries[0].Pending || entries[0].Text.Peek() != "hello a" {
		t.Fatalf("a failed bubble = %+v", entries)
	}
}

func TestDraftsArePerSession(t *testing.T) {
	app := testApp()
	m := New(app)
	m.Select("a")
	m.Draft.Set("draft a")
	m.Select("b")
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("b draft = %q, want empty", got)
	}
	m.Draft.Set("draft b")
	m.Select("a")
	if got := m.Draft.Peek(); got != "draft a" {
		t.Fatalf("a draft = %q, want draft a", got)
	}
	m.Select("b")
	if got := m.Draft.Peek(); got != "draft b" {
		t.Fatalf("b draft = %q, want draft b", got)
	}
}

func TestPendingStaysUntilNewUserMessage(t *testing.T) {
	app := testApp()
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(
		textMessage("user", 0, "继续"),
		textMessage("assistant", 1, "好的。"),
	))
	app.Conn.Set(state.Conn{Status: state.Open})
	m.Draft.Set("继续")
	entered := make(chan struct{})
	release := make(chan struct{})
	done := make(chan struct{}, 1)
	m.post = func(fn func()) {
		fn()
		select {
		case done <- struct{}{}:
		default:
		}
	}
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		close(entered)
		<-release
		return bridge.SendReply{Delivered: true}, nil
	}
	m.Send()
	waitCh(t, entered, "send to start")

	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("assistant", 2, "流式中…")}, FirstIndex: 2},
	})
	entries := m.Entries.Peek()
	if len(entries) == 0 || !entries[len(entries)-1].Pending {
		t.Fatalf("pending bubble disappeared on an unrelated assistant update: %d entries", len(entries))
	}
	close(release)
	waitCh(t, done, "send callback")

	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("user", 3, "继续")}, FirstIndex: 3},
	})
	for _, e := range m.Entries.Peek() {
		if e.Pending {
			t.Fatal("pending bubble stayed after a new matching user message")
		}
	}
}

func TestReselectKeepsLoadedTranscriptAndOlder(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	m := New(app)
	m.Select("t1")
	msgs := make([]bridge.RawMessage, 0, 60)
	for i := range 60 {
		role := "assistant"
		if i%2 == 0 {
			role = "user"
		}
		msgs = append(msgs, textMessage(role, i, fmt.Sprintf("Message %d", i)))
	}
	read := historyOf(msgs...)
	read.Cursor = new("c60")
	read.OlderCursor = new("o0")
	m.applyRead(read)
	before := len(m.Entries.Peek())

	m.Select("t1")
	if m.Status.Peek() != StatusReady {
		t.Fatalf("status = %v after reselect, want ready", m.Status.Peek())
	}
	if got := len(m.Entries.Peek()); got != before {
		t.Fatalf("entries = %d after reselect, want %d", got, before)
	}
	if m.Older.Peek() != "o0" {
		t.Fatalf("older = %q after reselect, want o0", m.Older.Peek())
	}
}
