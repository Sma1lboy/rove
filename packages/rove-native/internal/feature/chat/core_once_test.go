package chat

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestSendOnceForLostMidwayAndSpent(t *testing.T) {
	run := func(t *testing.T, first error, wantSame bool) {
		t.Helper()
		app := testApp()
		m := New(app)
		m.Select("t1")
		blockSubscribe(t, m, nil)
		m.applyRead(historyOf())
		app.Conn.Set(state.Conn{Status: state.Open})
		posts := make(chan func(), 8)
		m.post = func(fn func()) { posts <- fn }
		var (
			mu    sync.Mutex
			onces []string
			calls int
		)
		m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
			mu.Lock()
			onces = append(onces, once)
			calls++
			n := calls
			mu.Unlock()
			if n == 1 {
				return bridge.SendReply{}, first
			}
			return bridge.SendReply{Delivered: true}, nil
		}
		m.Draft.Set("hello")
		m.Send()
		fn := waitCh(t, posts, "first result")
		fn()
		entries := m.Entries.Peek()
		if len(entries) != 1 || !entries[0].Failed {
			t.Fatalf("failed entry = %+v", entries)
		}
		m.RetryUnsent(entries[0].Key)
		fn = waitCh(t, posts, "second result")
		fn()
		mu.Lock()
		defer mu.Unlock()
		if len(onces) != 2 {
			t.Fatalf("sends = %d", len(onces))
		}
		if (onces[0] == onces[1]) != wantSame {
			t.Fatalf("onces = %q, %q; want same=%v", onces[0], onces[1], wantSame)
		}
	}
	t.Run("lost midway keeps once", func(t *testing.T) {
		run(t, &bridge.APIError{Code: "NOT_CONNECTED", Message: "lost midway", Sent: true}, true)
	})
	t.Run("spent rotates once", func(t *testing.T) {
		run(t, &bridge.APIError{Code: "UNCONFIRMED", Message: "maybe", Spent: true}, false)
	})
}

func TestSubscribeFailureExhaustsAndRetriesByHand(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.subBackoff = []time.Duration{500 * time.Millisecond}
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	var allowed atomic.Bool
	var calls atomic.Int32
	m.request = func(ctx context.Context, op string, args any, out any) error {
		switch op {
		case "output.read":
			if target, ok := out.(*bridge.TranscriptRead); ok {
				*target = historyOf(textMessage("user", 0, "hi"))
			}
		case "transcript.subscribe":
			calls.Add(1)
			if !allowed.Load() {
				return &bridge.APIError{Code: "INTERNAL", Message: "down"}
			}
		}
		return nil
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	m.Select("t1")
	fn := waitCh(t, posts, "load")
	fn()
	fn = waitCh(t, posts, "first failure")
	fn()
	tt.Frame()
	if !tt.HasText(i18n.T("chat.subscribeRetrying")) {
		t.Fatalf("retrying state not shown: %q", tt.Texts())
	}
	tt.Advance(500 * time.Millisecond)
	fn = waitCh(t, posts, "retry timer")
	fn()
	fn = waitCh(t, posts, "second failure")
	fn()
	tt.Frame()
	if !tt.HasText(i18n.T("chat.subscribeFailed")) || !tt.HasText("down") {
		t.Fatalf("exhausted failure not shown: %q", tt.Texts())
	}
	if calls.Load() != 2 {
		t.Fatalf("subscribe calls = %d, want 2 (no more auto retries)", calls.Load())
	}
	allowed.Store(true)
	if err := tt.Click(i18n.T("chat.retry")); err != nil {
		t.Fatalf("retry button not clickable: %v", err)
	}
	fn = waitCh(t, posts, "manual subscribe result")
	fn()
	tt.Frame()
	if calls.Load() < 3 {
		t.Fatalf("subscribe calls = %d after manual retry", calls.Load())
	}
	if tt.HasText(i18n.T("chat.subscribeFailed")) || !m.current().subscribed {
		t.Fatalf("subscribe did not recover: %q subscribed=%v", tt.Texts(), m.current().subscribed)
	}
}
