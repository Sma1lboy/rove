package chat

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/syntax"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func blockSubscribe(t *testing.T, m *Model, handle func(op string, args any, out any) bool) {
	t.Helper()
	block := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "transcript.subscribe" || (op == "output.read" && handle == nil) {
			<-block
			return nil
		}
		if handle != nil && handle(op, args, out) {
			return nil
		}
		return nil
	}
}

func TestEmptyHistoryShowsEmptyNote(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	tt.Frame()
	if !tt.HasText(i18n.T("chat.noTranscript")) {
		t.Fatalf("empty history note missing: %q", tt.Texts())
	}
}

func TestSendFailureKeepsDraftTypedWhileSending(t *testing.T) {
	app := testApp()
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.Draft.Set("old")

	entered := make(chan struct{})
	release := make(chan struct{})
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		close(entered)
		<-release
		return bridge.SendReply{}, errors.New("connection lost")
	}
	m.Send()
	waitCh(t, entered, "send start")
	m.Draft.Set("new")
	close(release)
	fn := waitCh(t, posts, "send failure")
	fn()
	if got := m.Draft.Peek(); got != "new" {
		t.Fatalf("draft after failure = %q, want new", got)
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed || entries[0].Text.Peek() != "old" {
		t.Fatalf("failed bubble = %+v", entries)
	}
	m.Select("other")
	m.Select("t1")
	if got := m.Draft.Peek(); got != "new" {
		t.Fatalf("draft after switch = %q, want new", got)
	}
}

func TestSendFailureWhileAwayLeavesTypedDraft(t *testing.T) {
	app := testApp()
	m := New(app)
	m.Select("a")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.Draft.Set("old a")
	entered := make(chan struct{})
	release := make(chan struct{})
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		close(entered)
		<-release
		return bridge.SendReply{}, &bridge.APIError{Code: "NOT_CONNECTED", Message: "lost midway", Sent: true}
	}
	m.Send()
	waitCh(t, entered, "send start")
	m.Draft.Set("new a")
	m.Select("b")
	m.Draft.Set("draft b")
	close(release)
	for {
		fn := waitCh(t, posts, "send failure")
		fn()
		a := m.sessions["a"]
		if a != nil && len(a.pending) == 1 && a.pending[0].Failed {
			break
		}
	}
	if got := m.Draft.Peek(); got != "draft b" {
		t.Fatalf("b draft changed to %q", got)
	}
	if a := m.sessions["a"]; len(a.pending) != 1 || !a.pending[0].Failed || a.pending[0].Text.Peek() != "old a" {
		t.Fatalf("away failure did not land on a: %+v", a.pending)
	}
	m.Select("a")
	if got := m.Draft.Peek(); got != "new a" {
		t.Fatalf("a draft after failure away = %q, want new a", got)
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed || entries[0].Text.Peek() != "old a" {
		if len(entries) > 0 {
			t.Fatalf("a failed bubble after away failure = len %d failed %v text %q", len(entries), entries[0].Failed, entries[0].Text.Peek())
		}
		t.Fatalf("a failed bubble after away failure = %+v", entries)
	}
	m.Select("b")
	if got := m.Draft.Peek(); got != "draft b" {
		t.Fatalf("b draft after returning = %q", got)
	}
}

func TestSubscribeRetriesAndShowsFailure(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	var subCalls atomic.Int32
	m.request = func(ctx context.Context, op string, args any, out any) error {
		switch op {
		case "output.read":
			if target, ok := out.(*bridge.TranscriptRead); ok {
				*target = historyOf(textMessage("user", 0, "hi"))
			}
		case "transcript.subscribe":
			if subCalls.Add(1) == 1 {
				return &bridge.APIError{Code: "INTERNAL", Message: "busy"}
			}
		}
		return nil
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	m.Select("t1")
	fn := waitCh(t, posts, "load")
	fn()
	fn = waitCh(t, posts, "subscribe failure")
	fn()
	tt.Frame()
	if !tt.HasText(i18n.T("chat.subscribeRetrying")) || !tt.HasText("busy") {
		t.Fatalf("subscribe failure is not visible: %q", tt.Texts())
	}
	if subCalls.Load() != 1 {
		t.Fatalf("subscribe calls = %d, want 1 before retry", subCalls.Load())
	}
	tt.Advance(500 * time.Millisecond)
	fn = waitCh(t, posts, "retry timer")
	fn()
	fn = waitCh(t, posts, "subscribe success")
	fn()
	tt.Frame()
	if subCalls.Load() != 2 {
		t.Fatalf("subscribe calls = %d, want 2 after retry", subCalls.Load())
	}
	if tt.HasText(i18n.T("chat.subscribeRetrying")) || tt.HasText("busy") {
		t.Fatalf("subscribe error still visible after recovery: %q", tt.Texts())
	}
}

func TestSendOnceReusedAfterUncertainFailure(t *testing.T) {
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
			return bridge.SendReply{}, &bridge.APIError{Code: "UNCONFIRMED", Message: "may have arrived"}
		}
		return bridge.SendReply{Delivered: true}, nil
	}
	m.Draft.Set("hello")
	m.Send()
	fn := waitCh(t, posts, "first result")
	fn()
	if m.Draft.Peek() != "" {
		t.Fatalf("draft after uncertain failure = %q", m.Draft.Peek())
	}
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
		t.Fatalf("sends = %d, want 2", len(onces))
	}
	if onces[0] != onces[1] {
		t.Fatalf("retry got a new once: %q -> %q", onces[0], onces[1])
	}
}

func TestSendOnceRotatesAfterDefinitiveFailure(t *testing.T) {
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
	)
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		mu.Lock()
		onces = append(onces, once)
		mu.Unlock()
		return bridge.SendReply{Delivered: false, Reason: "engine is gone"}, nil
	}
	m.Draft.Set("hello")
	m.Send()
	fn := waitCh(t, posts, "first reply")
	fn()
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed {
		t.Fatalf("failed entry = %+v", entries)
	}
	m.RetryUnsent(entries[0].Key)
	fn = waitCh(t, posts, "second reply")
	fn()
	mu.Lock()
	defer mu.Unlock()
	if len(onces) != 2 || onces[0] == onces[1] {
		t.Fatalf("onces = %v, want a fresh once after a definitive failure", onces)
	}
}

func TestScrollingToTopAutoLoadsOlderWithoutJump(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	msgs := make([]bridge.RawMessage, 0, 60)
	for i := 100; i < 160; i++ {
		role := "assistant"
		if i%2 == 0 {
			role = "user"
		}
		msgs = append(msgs, textMessage(role, i, fmt.Sprintf("Message %d", i)))
	}
	olderMsgs := make([]bridge.RawMessage, 0, 50)
	for i := 50; i < 100; i++ {
		role := "assistant"
		if i%2 == 0 {
			role = "user"
		}
		olderMsgs = append(olderMsgs, textMessage(role, i, fmt.Sprintf("Message %d", i)))
	}
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	blockSubscribe(t, m, func(op string, args any, out any) bool {
		if op != "output.read" {
			return false
		}
		target, ok := out.(*bridge.TranscriptRead)
		if !ok {
			return false
		}
		cursor := ""
		if typed, ok := args.(map[string]any); ok {
			if c, ok := typed["cursor"].(string); ok {
				cursor = c
			}
		}
		if cursor != "o100" {
			return false
		}
		*target = bridge.TranscriptRead{
			Source:  "history",
			History: &bridge.History{Messages: olderMsgs, FirstIndex: 50},
			Cursor:  new("c50"),
		}
		return true
	})
	read := bridge.TranscriptRead{
		Source:      "history",
		History:     &bridge.History{Messages: msgs, FirstIndex: 100},
		Cursor:      new("c159"),
		OlderCursor: new("o100"),
	}
	m.applyRead(read)

	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if !tt.HasText("Message 159") {
		t.Fatalf("not at the end: %q", tailTexts(tt.Texts()))
	}
	tt.Scroll(ui.Point{X: 400, Y: 260}, 0, -20000)
	tt.Frame()
	tt.Frame()
	fn := waitCh(t, posts, "older page request")
	fn()
	tt.Frame()
	if got := len(m.Entries.Peek()); got != 110 {
		t.Fatalf("entries = %d, want 110 after auto-loading older", got)
	}
	if !tt.HasText("Message 100") || tt.HasText("Message 50") {
		t.Fatalf("view jumped after prepending older messages: %q", tt.Texts())
	}
}

func TestShortTranscriptAutoFillsOlder(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	blockSubscribe(t, m, func(op string, args any, out any) bool {
		if op != "output.read" {
			return false
		}
		target, ok := out.(*bridge.TranscriptRead)
		if !ok {
			return false
		}
		*target = bridge.TranscriptRead{
			Source: "history",
			History: &bridge.History{
				Messages:   []bridge.RawMessage{textMessage("user", 4, "Message 4"), textMessage("assistant", 5, "Message 5")},
				FirstIndex: 4,
			},
		}
		return true
	})
	m.applyRead(bridge.TranscriptRead{
		Source: "history",
		History: &bridge.History{
			Messages:   []bridge.RawMessage{textMessage("user", 6, "Message 6"), textMessage("assistant", 7, "Message 7")},
			FirstIndex: 6,
		},
		OlderCursor: new("o6"),
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if !tt.HasText("Message 7") {
		t.Fatalf("initial transcript missing: %q", tt.Texts())
	}
	tt.Frame()
	fn := waitCh(t, posts, "older page request")
	fn()
	tt.Frame()
	if got := len(m.Entries.Peek()); got != 4 {
		t.Fatalf("entries = %d, want 4 after auto-fill", got)
	}
	if !tt.HasText("Message 4") || !tt.HasText("Message 7") {
		t.Fatalf("auto-filled messages missing: %q", tt.Texts())
	}
}

func TestTerminalSessionShowsTail(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	blockSubscribe(t, m, nil)
	m.applyRead(bridge.TranscriptRead{
		Source:   "terminal",
		Terminal: &bridge.TerminalTail{Tail: []string{"$ echo hi", "hi"}},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if !tt.HasText("$ echo hi") || !tt.HasText("hi") {
		t.Fatalf("terminal tail missing: %q", tt.Texts())
	}
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:   "t1",
		Reset:    true,
		Source:   "terminal",
		Terminal: &bridge.TerminalTail{Tail: []string{"$ date", "today"}},
	})
	tt.Frame()
	if !tt.HasText("today") || tt.HasText("$ echo hi") {
		t.Fatalf("terminal tail update wrong: %q", tt.Texts())
	}
}

func TestThemeNameChangeUpdatesCodeText(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(textMessage("assistant", 0, "```ts\nexport const x = 1\n```")))
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if !tt.HasText("export const x = 1") {
		t.Fatalf("code block text missing: %q", tt.Texts())
	}
	before := m.md.Theme.CodeColors.Tokens[syntax.TokenKeyword].Color
	if before != m.md.Theme.CodeColors.Tokens[syntax.TokenString].Color {
		t.Fatalf("code block should be monochrome: keyword %v, string %v", before, m.md.Theme.CodeColors.Tokens[syntax.TokenString].Color)
	}
	made := tt.Stats().Made
	pals := app.Palettes.Peek()
	pals.Dark.Ink = style.Hex("#ff00ff")
	pals.Light.Ink = style.Hex("#00ffff")
	app.Palettes.Set(pals)
	tt.Frame()
	tt.Frame()
	after := m.md.Theme.CodeColors.Tokens[syntax.TokenKeyword].Color
	if after == before {
		t.Fatalf("code text color did not follow the palette change: %v", after)
	}
	if tt.Stats().Made == made {
		t.Fatal("rendered markdown was not rebuilt for the new theme")
	}
	if !tt.HasText("export const x = 1") {
		t.Fatalf("code block disappeared after theme change: %q", tt.Texts())
	}
}

func TestThemeChangeKeepsReadingPlace(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	blockSubscribe(t, m, nil)
	msgs := make([]bridge.RawMessage, 0, 60)
	for i := 0; i < 60; i++ {
		role := "assistant"
		if i%2 == 0 {
			role = "user"
		}
		msgs = append(msgs, textMessage(role, i, fmt.Sprintf("Message %d", i)))
	}
	m.applyRead(bridge.TranscriptRead{
		Source:  "history",
		History: &bridge.History{Messages: msgs, FirstIndex: 0},
		Cursor:  new("c60"),
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	tt.Scroll(ui.Point{X: 400, Y: 260}, 0, -1400)
	tt.Frame()
	minBefore, _, ok := visibleMessages(tt.Texts())
	if !ok || minBefore == 0 {
		t.Fatalf("scroll did not move up: %q", tailTexts(tt.Texts()))
	}
	pals := app.Palettes.Peek()
	pals.Dark.SyntaxKeyword = style.Hex("#ff00ff")
	app.Palettes.Set(pals)
	tt.Frame()
	tt.Frame()
	minAfter, _, ok := visibleMessages(tt.Texts())
	if !ok {
		t.Fatalf("no messages after theme change: %q", tt.Texts())
	}
	if minAfter < minBefore-1 || minAfter > minBefore+1 {
		t.Fatalf("theme change moved reading place: first visible %d -> %d", minBefore, minAfter)
	}
}
