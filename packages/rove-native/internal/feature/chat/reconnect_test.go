package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"testing"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func TestReconnectResubscribesWithCursorAndKeepsTranscript(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	m := New(app)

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

	var (
		mu       sync.Mutex
		subCalls []map[string]any
		subCh    = make(chan struct{}, 4)
		ops      []string
	)
	m.request = func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		ops = append(ops, op)
		mu.Unlock()
		switch op {
		case "output.read":
			if target, ok := out.(*bridge.TranscriptRead); ok {
				*target = read
			}
		case "transcript.subscribe":
			mu.Lock()
			if typed, ok := args.(map[string]any); ok {
				copied := map[string]any{}
				for k, v := range typed {
					copied[k] = v
				}
				subCalls = append(subCalls, copied)
			}
			mu.Unlock()
			subCh <- struct{}{}
		}
		return nil
	}
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.Select("t1")
	fn := waitCh(t, posts, "initial load")
	fn()
	waitCh(t, subCh, "initial subscribe")
	fn = waitCh(t, posts, "initial subscribe result")
	fn()
	if m.Status.Peek() != StatusReady || len(m.Entries.Peek()) != 60 {
		t.Fatalf("after load: status=%v entries=%d", m.Status.Peek(), len(m.Entries.Peek()))
	}
	m.reconnect()
	waitCh(t, subCh, "resubscribe")
	fn = waitCh(t, posts, "resubscribe result")
	fn()
	mu.Lock()
	last := subCalls[len(subCalls)-1]
	calls := len(subCalls)
	mu.Unlock()
	if calls < 2 || last["cursor"] != "c60" || last["taskId"] != "t1" {
		t.Fatalf("subscribe calls = %d, last = %v", calls, last)
	}
	if m.Status.Peek() != StatusReady || len(m.Entries.Peek()) != 60 {
		t.Fatalf("after reconnect: status=%v entries=%d", m.Status.Peek(), len(m.Entries.Peek()))
	}
	if m.Older.Peek() != "o0" {
		t.Fatalf("older after reconnect = %q, want o0", m.Older.Peek())
	}

	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Reset:   true,
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("user", 0, "fresh")}, FirstIndex: 0},
	})
	if m.Status.Peek() != StatusReady || len(m.Entries.Peek()) != 1 || m.Entries.Peek()[0].Text.Peek() != "fresh" {
		t.Fatalf("after reset: status=%v entries=%d", m.Status.Peek(), len(m.Entries.Peek()))
	}
}

func TestTranscriptKeepsToolInputOutputAndRunning(t *testing.T) {
	tr := NewTranscript()
	tr.Merge([]bridge.RawMessage{{
		Role:  "assistant",
		Index: new(1),
		Blocks: []bridge.RawBlock{
			{Type: "tool_call", CallID: "c1", Name: "Bash", Input: json.RawMessage(`{"command":"ls -la"}`)},
			{Type: "tool_call", CallID: "c2", Name: "Read", Input: json.RawMessage(`{"file_path":"/tmp/x"}`)},
		},
	}}, 1)
	entry := tr.Entries()[0]
	if len(entry.Tools) != 2 {
		t.Fatalf("tools = %d", len(entry.Tools))
	}
	if string(entry.Tools[0].Input) != `{"command":"ls -la"}` || !entry.Tools[0].Running {
		t.Fatalf("call tool = %+v", entry.Tools[0])
	}
	if !entry.Tools[1].Running {
		t.Fatalf("second call tool = %+v", entry.Tools[1])
	}
	tr.Merge([]bridge.RawMessage{{
		Role:  "user",
		Index: new(2),
		Blocks: []bridge.RawBlock{
			{Type: "tool_result", CallID: "c1", Output: json.RawMessage(`"total 0\n"`), IsError: true},
		},
	}}, 2)
	entry = tr.Entries()[0]
	if entry.Tools[0].Output != "total 0\n" || !entry.Tools[0].Failed || entry.Tools[0].Running {
		t.Fatalf("finished tool = %+v", entry.Tools[0])
	}
	if entry.Tools[1].Running || entry.Tools[1].Failed {
		t.Fatalf("other tool = %+v", entry.Tools[1])
	}
}
