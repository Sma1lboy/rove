package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func blockMsg(role string, index int, ts string, blocks ...bridge.RawBlock) bridge.RawMessage {
	return bridge.RawMessage{Role: role, Index: new(index), Timestamp: ts, Blocks: blocks}
}

func TestFailedSendStaysInTranscriptWithRetryEditRemove(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	var mu sync.Mutex
	var onces []string
	calls := 0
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
	fn := waitCh(t, posts, "send result")
	fn()
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed || !entries[0].Uncertain || entries[0].Pending {
		t.Fatalf("failed entry not kept: len=%d %+v", len(entries), entries)
	}
	failedKey := entries[0].Key
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("draft after failure = %q, want empty", got)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	for _, want := range []string{i18n.T("chat.unsure"), i18n.T("chat.resend"), i18n.T("chat.edit"), i18n.T("chat.remove")} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q in %q", want, tt.Texts())
		}
	}
	if err := tt.Click(i18n.T("chat.resend")); err != nil {
		t.Fatalf("resend not clickable: %v", err)
	}
	fn = waitCh(t, posts, "retry result")
	fn()
	mu.Lock()
	if len(onces) != 2 || onces[0] != onces[1] {
		t.Fatalf("retry onces = %q", onces)
	}
	mu.Unlock()
	entries = m.Entries.Peek()
	if len(entries) != 1 || entries[0].Key != failedKey || !entries[0].Pending || entries[0].Failed {
		t.Fatalf("retry did not move entry back to pending: %+v", entries)
	}
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("user", 0, "hello")}, FirstIndex: 0},
	})
	for _, e := range m.Entries.Peek() {
		if e.Key == failedKey {
			t.Fatal("pending entry stayed after transcript confirmed it")
		}
	}
}

func TestUnsentEditAndRemove(t *testing.T) {
	i18n.Set("zh")
	newFailed := func(t *testing.T) (*state.App, *Model, chan func()) {
		t.Helper()
		app := testApp()
		app.Selected.Set("t1")
		m := New(app)
		m.Select("t1")
		blockSubscribe(t, m, nil)
		m.applyRead(historyOf())
		app.Conn.Set(state.Conn{Status: state.Open})
		posts := make(chan func(), 8)
		m.post = func(fn func()) { posts <- fn }
		m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
			return bridge.SendReply{Delivered: false, Reason: "engine is gone"}, nil
		}
		m.Draft.Set("hello")
		m.Send()
		fn := waitCh(t, posts, "send result")
		fn()
		return app, m, posts
	}
	t.Run("edit returns text to draft", func(t *testing.T) {
		app, m, _ := newFailed(t)
		m.Draft.Set("")
		tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
		tt.Frame()
		if err := tt.Click(i18n.T("chat.edit")); err != nil {
			t.Fatalf("edit not clickable: %v", err)
		}
		if got := m.Draft.Peek(); got != "hello" {
			t.Fatalf("draft after edit = %q, want hello", got)
		}
		if len(m.Entries.Peek()) != 0 {
			t.Fatalf("failed entry stayed after edit: %+v", m.Entries.Peek())
		}
	})
	t.Run("edit does not duplicate draft text", func(t *testing.T) {
		app, m, _ := newFailed(t)
		m.Draft.Set("new\nhello")
		tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
		tt.Frame()
		if err := tt.Click(i18n.T("chat.edit")); err != nil {
			t.Fatalf("edit not clickable: %v", err)
		}
		if got := m.Draft.Peek(); got != "new\nhello" {
			t.Fatalf("draft after edit = %q, want new\\nhello", got)
		}
	})
	t.Run("remove clears entry and keeps draft", func(t *testing.T) {
		app, m, _ := newFailed(t)
		m.Draft.Set("typed later")
		tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
		tt.Frame()
		if err := tt.Click(i18n.T("chat.remove")); err != nil {
			t.Fatalf("remove not clickable: %v", err)
		}
		if len(m.Entries.Peek()) != 0 {
			t.Fatalf("failed entry stayed after remove: %+v", m.Entries.Peek())
		}
		if got := m.Draft.Peek(); got != "typed later" {
			t.Fatalf("draft after remove = %q, want typed later", got)
		}
	})
}

func TestUnsentResendLeavesComposerDraftAlone(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	calls := 0
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		calls++
		if calls == 1 {
			return bridge.SendReply{}, &bridge.APIError{Code: "UNCONFIRMED", Message: "may have arrived"}
		}
		return bridge.SendReply{Delivered: true}, nil
	}
	m.Draft.Set("hello")
	m.Send()
	fn := waitCh(t, posts, "send result")
	fn()
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("draft after failure = %q, want empty", got)
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed {
		t.Fatalf("failed entry not kept: %+v", entries)
	}
	m.Draft.Set("typed while failed")
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Click(i18n.T("chat.resend")); err != nil {
		t.Fatalf("resend not clickable: %v", err)
	}
	if got := m.Draft.Peek(); got != "typed while failed" {
		t.Fatalf("draft changed during resend = %q", got)
	}
	fn = waitCh(t, posts, "retry result")
	fn()
	if got := m.Draft.Peek(); got != "typed while failed" {
		t.Fatalf("draft after resend = %q, want typed while failed", got)
	}
}

func TestUncertainUnsentClearsWhenUserMessageArrives(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		return bridge.SendReply{}, &bridge.APIError{Code: "UNCONFIRMED", Message: "maybe"}
	}
	m.Draft.Set("hello")
	m.Send()
	fn := waitCh(t, posts, "send result")
	fn()
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID:  "t1",
		Source:  "history",
		History: &bridge.History{Messages: []bridge.RawMessage{textMessage("user", 0, "hello")}, FirstIndex: 0},
	})
	for _, e := range m.Entries.Peek() {
		if e.Failed {
			t.Fatalf("uncertain unsent stayed after transcript confirmed: %+v", e)
		}
	}
	if m.current().unsent != nil {
		t.Fatalf("unsent once was not cleared: %+v", m.current().unsent)
	}
}

func TestQueuedSendDisconnectRetryReusesOnce(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	sent := make(chan map[string]any, 4)
	calls := 0
	never := make(chan struct{})
	var mu sync.Mutex
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "transcript.subscribe" {
			<-never
			return nil
		}
		if op != "tab.send" {
			return nil
		}
		if a, ok := args.(map[string]any); ok {
			sent <- a
		}
		mu.Lock()
		calls++
		n := calls
		mu.Unlock()
		if n == 1 {
			return &bridge.APIError{Code: "NOT_CONNECTED", Message: "lost midway", Sent: true}
		}
		if r, ok := out.(*bridge.SendReply); ok {
			*r = bridge.SendReply{Queued: true}
		}
		return nil
	}
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	h := m.composerHandle()
	m.Draft.Set("排队消息")
	h.Send(true)
	first := waitCh(t, sent, "queued send")
	fn := waitCh(t, posts, "queued failure")
	fn()
	if first["queue"] != true || first["once"] == "" {
		t.Fatalf("first queued args = %v", first)
	}
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("draft after queued failure = %q", got)
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed {
		t.Fatalf("queued failed entry = %+v", entries)
	}
	m.RetryUnsent(entries[0].Key)
	second := waitCh(t, sent, "queued retry")
	fn = waitCh(t, posts, "queued success")
	fn()
	if second["once"] != first["once"] {
		t.Fatalf("queued retry changed once: %q -> %q", first["once"], second["once"])
	}
	if second["queue"] != true {
		t.Fatalf("queued retry args = %v", second)
	}
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("draft after queued success = %q", got)
	}
	if len(m.Entries.Peek()) != 0 {
		t.Fatalf("queued success left entries: %+v", m.Entries.Peek())
	}
}

func TestQueuedSendSuccessClearsDraftAfterSwitchAway(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("a")
	m := New(app)
	m.Select("a")
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	entered := make(chan struct{}, 1)
	release := make(chan struct{})
	never := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		switch op {
		case "tab.send":
			entered <- struct{}{}
			<-release
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Queued: true}
			}
		case "output.read", "transcript.subscribe":
			<-never
		}
		return nil
	}
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	m.Draft.Set("排队给 a")
	m.AddAttachment(feature.Attachment{ID: "att-a", Name: "a.txt", Path: "/tmp/a.txt"})
	m.composerHandle().Send(true)
	waitCh(t, entered, "queued send start")
	m.Select("b")
	m.Draft.Set("b 的草稿")
	release <- struct{}{}
	fn := waitCh(t, posts, "queued success")
	fn()
	if got := m.Draft.Peek(); got != "b 的草稿" {
		t.Fatalf("b draft changed to %q", got)
	}
	m.Select("a")
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("a draft kept after switched-away queued success: %q", got)
	}
	if len(m.Attachments.Peek()) != 0 {
		t.Fatalf("a attachments kept: %+v", m.Attachments.Peek())
	}
	if len(m.Entries.Peek()) != 0 {
		t.Fatalf("queued success left transcript entries: %+v", m.Entries.Peek())
	}
}

func TestQueuedSendKeepsNewDraftTypedDuringSend(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	entered := make(chan struct{}, 1)
	release := make(chan struct{})
	never := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "transcript.subscribe" {
			<-never
			return nil
		}
		if op == "tab.send" {
			entered <- struct{}{}
			<-release
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Queued: true}
			}
		}
		return nil
	}
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	m.Draft.Set("原始")
	m.AddAttachment(feature.Attachment{ID: "att-old", Name: "old.txt", Path: "/tmp/old.txt"})
	m.composerHandle().Send(true)
	waitCh(t, entered, "queued send start")
	if got := m.Draft.Peek(); got != "" {
		t.Fatalf("draft not cleared at send start: %q", got)
	}
	m.Draft.Set(m.Draft.Peek() + "新打的字")
	m.AddAttachment(feature.Attachment{ID: "att-new", Name: "new.txt", Path: "/tmp/new.txt"})
	release <- struct{}{}
	fn := waitCh(t, posts, "queued success")
	fn()
	if got := m.Draft.Peek(); got != "新打的字" {
		t.Fatalf("draft after typed-during-send success = %q, want 新打的字", got)
	}
	atts := m.Attachments.Peek()
	if len(atts) != 1 || atts[0].Path != "/tmp/new.txt" {
		t.Fatalf("attachments after typed-during-send success = %+v", atts)
	}
}

func TestAttachmentOnlySendThroughComposerHandle(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	sent := make(chan map[string]any, 2)
	never := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "transcript.subscribe" {
			<-never
			return nil
		}
		if op == "tab.send" {
			if a, ok := args.(map[string]any); ok {
				sent <- a
			}
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Delivered: true}
			}
		}
		return nil
	}
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	m.AddAttachment(feature.Attachment{ID: "att-1", Name: "notes.txt", Path: "/tmp/notes.txt"})
	m.composerHandle().Send(false)
	args := waitCh(t, sent, "attachment-only send")
	fn := waitCh(t, posts, "attachment-only result")
	fn()
	if args["prompt"] != "files[0]: /tmp/notes.txt" {
		t.Fatalf("attachment-only prompt = %q", args["prompt"])
	}
	if _, ok := args["queue"]; ok {
		t.Fatalf("attachment-only direct send queued: %v", args)
	}
	if len(m.Attachments.Peek()) != 0 {
		t.Fatalf("attachments stayed after send: %+v", m.Attachments.Peek())
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || entries[0].Text.Peek() != "files[0]: /tmp/notes.txt" {
		t.Fatalf("attachment-only bubble = %+v", entries)
	}
}

func TestQuestionChangedSendReturnsToDraft(t *testing.T) {
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		return bridge.SendReply{}, &bridge.APIError{Code: "QUESTION_CHANGED", Message: "changed"}
	}
	m.Draft.Set("hello")
	m.Send()
	fn := waitCh(t, posts, "send result")
	fn()
	if len(m.Entries.Peek()) != 0 {
		t.Fatalf("changed question left a failed bubble: %+v", m.Entries.Peek())
	}
	if got := m.Draft.Peek(); got != "hello" {
		t.Fatalf("draft after changed question = %q", got)
	}
}

func TestConsecutiveToolCallsFoldAndStayTight(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	msgs := []bridge.RawMessage{
		blockMsg("user", 0, "", bridge.RawBlock{Type: "text", Text: "go"}),
		blockMsg("assistant", 1, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c1", Name: "Bash", Input: json.RawMessage(`{"command":"git status"}`)},
		),
		blockMsg("assistant", 2, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c2", Name: "Bash", Input: json.RawMessage(`{"command":"ls -la"}`)},
		),
		blockMsg("assistant", 3, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c3", Name: "Read", Input: json.RawMessage(`{"file_path":"/repo/a.go"}`)},
		),
		blockMsg("assistant", 4, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c4", Name: "Grep", Input: json.RawMessage(`{"pattern":"needle"}`)},
		),
		blockMsg("assistant", 5, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c5", Name: "Read", Input: json.RawMessage(`{"file_path":"/repo/b.go"}`)},
		),
		blockMsg("user", 6, "",
			bridge.RawBlock{Type: "tool_result", CallID: "c1", Output: json.RawMessage(`"clean"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c2", Output: json.RawMessage(`"boom"`), IsError: true},
			bridge.RawBlock{Type: "tool_result", CallID: "c3", Output: json.RawMessage(`"ok"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c4", Output: json.RawMessage(`"ok"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c5", Output: json.RawMessage(`"ok"`)},
		),
	}
	m.applyRead(bridge.TranscriptRead{
		Source:  "history",
		History: &bridge.History{Messages: msgs, FirstIndex: 0},
	})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	texts := strings.Join(tt.Texts(), " | ")
	if !strings.Contains(texts, "5 次工具调用") || !strings.Contains(texts, "1 次失败") {
		t.Fatalf("tool run not folded with failure count: %q", texts)
	}
	if strings.Contains(texts, "git status") {
		t.Fatalf("folded tool rows visible before opening: %q", texts)
	}
	if err := tt.Click("5 次工具调用 1 次失败"); err != nil {
		t.Fatalf("fold not clickable: %v", err)
	}
	tt.Frame()
	first, ok := tt.Find("git status")
	if !ok {
		t.Fatalf("first tool row missing after open: %q", tt.Texts())
	}
	second, ok := tt.Find("ls -la")
	if !ok {
		t.Fatalf("second tool row missing after open: %q", tt.Texts())
	}
	if gap := second.Y - first.Y; gap < 24 || gap > 32 {
		t.Fatalf("consecutive tool row stride = %.1f, want tight 28-30", gap)
	}
}

func TestCodeBlockHasNoLanguageHeaderAndCopies(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(textMessage("assistant", 0, "```ts\nexport const x = 1\n```")))
	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	tt.Frame()
	for _, tx := range tt.Texts() {
		if strings.TrimSpace(tx) == "ts" {
			t.Fatalf("code block language header shown: %q", tt.Texts())
		}
	}
	rect, ok := tt.Find("export const x = 1")
	if !ok {
		t.Fatalf("code text missing: %q", tt.Texts())
	}
	tt.MoveTo(ui.Point{X: rect.X + rect.W/2, Y: rect.Y + rect.H/2})
	tt.Frame()
	if err := tt.Click(i18n.T("chat.copyCode")); err != nil {
		t.Fatalf("copy button not clickable: %v", err)
	}
	tt.Frame()
	if got := tt.Clipboard(); !strings.Contains(got, "export const x = 1") {
		t.Fatalf("clipboard = %q", got)
	}
}

func TestLiveTurnStatusThinkingToolsAndLiveText(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	msgs := []bridge.RawMessage{
		blockMsg("user", 0, "", bridge.RawBlock{Type: "text", Text: "go"}),
		blockMsg("assistant", 1, "2026-12-26T00:00:00Z",
			bridge.RawBlock{Type: "thinking", Text: "First look around\nThen check tests"},
			bridge.RawBlock{Type: "text", Text: "Looking"},
			bridge.RawBlock{Type: "tool_call", CallID: "c1", Name: "Bash", Input: json.RawMessage(`{"command":"git status"}`)},
		),
		blockMsg("assistant", 2, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c2", Name: "Read", Input: json.RawMessage(`{"file_path":"/repo/main.go"}`)},
		),
		blockMsg("assistant", 3, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c3", Name: "Grep", Input: json.RawMessage(`{"pattern":"needle"}`)},
		),
		blockMsg("assistant", 4, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c4", Name: "Edit", Input: json.RawMessage(`{"file_path":"/repo/a.go","old_string":"a","new_string":"b"}`)},
		),
		blockMsg("assistant", 5, "",
			bridge.RawBlock{Type: "tool_call", CallID: "c5", Name: "Read", Input: json.RawMessage(`{"file_path":"/repo/b.go"}`)},
		),
		blockMsg("user", 6, "",
			bridge.RawBlock{Type: "tool_result", CallID: "c1", Output: json.RawMessage(`"clean"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c2", Output: json.RawMessage(`"boom"`), IsError: true},
			bridge.RawBlock{Type: "tool_result", CallID: "c3", Output: json.RawMessage(`"ok"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c4", Output: json.RawMessage(`"done"`)},
			bridge.RawBlock{Type: "tool_result", CallID: "c5", Output: json.RawMessage(`"ok"`)},
		),
	}
	m.applyRead(bridge.TranscriptRead{Source: "history", History: &bridge.History{Messages: msgs, FirstIndex: 0}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	for _, want := range []string{"5 次工具调用", "1 次失败"} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q in %q", want, tt.Texts())
		}
	}
	if tt.HasText("思考") || tt.HasText("First look around") {
		t.Fatalf("finished thinking was shown: %q", tt.Texts())
	}
	if tt.HasText("git status") {
		t.Fatalf("folded tools were exposed: %q", tt.Texts())
	}
	if err := tt.Click("5 次工具调用 1 次失败"); err != nil {
		t.Fatalf("tools fold not clickable: %v", err)
	}
	tt.Advance(300 * time.Millisecond)
	for _, want := range []string{"git status", "needle", "/repo/a.go"} {
		if !tt.HasText(want) {
			t.Fatalf("expanded tool %q missing: %q", want, tt.Texts())
		}
	}

	base := tt.Now().UnixMilli()
	live := &bridge.LiveState{
		Working: true,
		Text:    "Checking now",
		Tool:    "Bash git status",
		Progress: &bridge.LiveProgress{
			StartedAt: base - 5000,
			MovedAt:   base,
			Phase:     "tool",
			Plan:      &bridge.LivePlan{Done: 1, Total: 3},
		},
	}
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: live, At: base})
	tt.Frame()
	for _, want := range []string{"运行 git status", "计划 1/3", "5s", "Checking now", "前面还有 2 步"} {
		if !tt.HasText(want) {
			t.Fatalf("missing live status %q in %q", want, tt.Texts())
		}
	}
	tt.Advance(2 * time.Second)
	if !tt.HasText("7s") {
		t.Fatalf("elapsed did not tick: %q", tt.Texts())
	}
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: nil})
	tt.Frame()
	if tt.HasText("运行 git status") || tt.HasText("Checking now") {
		t.Fatalf("live status stayed after turn end: %q", tt.Texts())
	}
	if !tt.HasText("5 次工具调用") {
		t.Fatalf("turn-end tool summary missing: %q", tt.Texts())
	}
}

func TestThinkingShowsOnlyWhileStreaming(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	msgs := []bridge.RawMessage{
		blockMsg("user", 0, "", bridge.RawBlock{Type: "text", Text: "go"}),
		blockMsg("assistant", 1, "2026-12-26T00:00:00Z",
			bridge.RawBlock{Type: "thinking", Text: "Drafting"},
			bridge.RawBlock{Type: "text", Text: "Hel"},
		),
	}
	m.applyRead(bridge.TranscriptRead{Source: "history", History: &bridge.History{Messages: msgs, FirstIndex: 0}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText("思考") || tt.HasText("Drafting") {
		t.Fatalf("finished thinking shown: %q", tt.Texts())
	}
	m.applyUpdate(bridge.TranscriptUpdate{
		TaskID: "t1",
		Source: "history",
		History: &bridge.History{Messages: []bridge.RawMessage{
			blockMsg("assistant", 1, "2026-12-26T00:00:00Z",
				bridge.RawBlock{Type: "thinking", Text: "Drafting"},
				bridge.RawBlock{Type: "text", Text: "Hello"},
			),
		}, FirstIndex: 1},
	})
	tt.Frame()
	if !tt.HasText("思考") || !tt.HasText("Drafting") {
		t.Fatalf("streaming thinking missing: %q", tt.Texts())
	}
	tt.Advance(600 * time.Millisecond)
	if tt.HasText("思考") {
		t.Fatalf("settled thinking stayed: %q", tt.Texts())
	}
}

func TestEntryActionsCopyAndQuote(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(
		textMessage("user", 0, "hello"),
		textMessage("assistant", 1, "reply"),
	))
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if err := tt.Hover("hello"); err != nil {
		t.Fatalf("hover entry: %v", err)
	}
	tt.Frame()
	if err := tt.Click(i18n.T("chat.copy")); err != nil {
		t.Fatalf("copy not clickable: %v", err)
	}
	tt.Frame()
	if got := tt.Clipboard(); got != "hello" {
		t.Fatalf("clipboard = %q", got)
	}
	if err := tt.Click(i18n.T("chat.quote")); err != nil {
		t.Fatalf("quote not clickable: %v", err)
	}
	if got := m.Draft.Peek(); got != "> hello\n\n" {
		t.Fatalf("quoted draft = %q", got)
	}
	m.SetDraft("")
	m.QuoteEntry("t:1")
	if got := m.Draft.Peek(); got != "> reply\n\n" {
		t.Fatalf("assistant quoted draft = %q", got)
	}
	m.SetDraft("typed")
	m.QuoteEntry("t:0")
	if got := m.Draft.Peek(); got != "typed\n\n> hello\n\n" {
		t.Fatalf("appended quote = %q", got)
	}
}

func TestLiveSubscribeRequestsTabsLiveAndContext(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	app.Conn.Set(state.Conn{Status: state.Open})
	var mu sync.Mutex
	ops := []string{}
	var liveTab, ctxTab string
	m.request = func(ctx context.Context, op string, args any, out any) error {
		mu.Lock()
		ops = append(ops, op)
		if a, ok := args.(map[string]any); ok {
			if v, ok := a["tabId"].(string); ok {
				if op == "live.subscribe" {
					liveTab = v
				}
				if op == "context.usage" {
					ctxTab = v
				}
			}
		}
		mu.Unlock()
		switch op {
		case "task.tabs":
			if r, ok := out.(*bridge.TabsReply); ok {
				*r = bridge.TabsReply{Tabs: []bridge.TabRow{{ID: "term", Kind: "terminal"}, {ID: "tab1", Kind: "engine"}}}
			}
		case "live.subscribe":
			if r, ok := out.(*bridge.LiveSubscribeReply); ok {
				r.Live = &bridge.LiveState{
					Working: true,
					Tool:    "Bash git status",
					Progress: &bridge.LiveProgress{
						Phase: "tool",
						Plan:  &bridge.LivePlan{Done: 1, Total: 3},
					},
				}
			}
		case "context.usage":
			used, window := 8500, 200000
			if r, ok := out.(*bridge.ContextUsageReply); ok {
				*r = bridge.ContextUsageReply{Meter: &bridge.ContextMeter{Used: used, Window: &window}}
			}
		}
		return nil
	}
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	m.applyRead(historyOf(textMessage("user", 0, "go")))
	deadline := time.After(2 * time.Second)
	for {
		if m.current().liveSubscribed && m.Live.Peek().ContextUsed == 8500 {
			break
		}
		select {
		case fn := <-posts:
			fn()
		case <-deadline:
			t.Fatalf("live subscription did not settle: ops=%v live=%+v", ops, m.Live.Peek())
		}
	}
	mu.Lock()
	if liveTab != "tab1" || ctxTab != "tab1" {
		t.Fatalf("tab ids: live=%q ctx=%q", liveTab, ctxTab)
	}
	found := map[string]bool{}
	for _, op := range ops {
		found[op] = true
	}
	for _, want := range []string{"task.tabs", "live.subscribe", "context.usage"} {
		if !found[want] {
			t.Fatalf("missing request %q in %v", want, ops)
		}
	}
	mu.Unlock()
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	for _, want := range []string{"运行 git status", "计划 1/3", "8.5k/200k tokens"} {
		if !tt.HasText(want) {
			t.Fatalf("missing %q in %q", want, tt.Texts())
		}
	}
}

func TestSendWhileQuestionOpenPassesAskIdentity(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	sent := make(chan map[string]any, 4)
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "tab.send" {
			if a, ok := args.(map[string]any); ok {
				sent <- a
			}
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Delivered: true}
			}
		}
		return nil
	}
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	m.applyRead(historyOf())
	fn := waitCh(t, posts, "subscribe result")
	fn()
	app.Conn.Set(state.Conn{Status: state.Open})
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: &bridge.LiveState{
		Working: true,
		Ask:     &bridge.LiveAsk{ID: "q1", Title: "Pick one", Question: true, Options: []bridge.LiveOption{{Key: "a", Label: "A"}}},
	}})
	m.Draft.Set("my answer")
	m.Send()
	args := waitCh(t, sent, "question answer send")
	fn = waitCh(t, posts, "question answer result")
	fn()
	if args["ask"] != "q1" {
		t.Fatalf("tab.send args = %v, want ask=q1", args)
	}
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: &bridge.LiveState{
		Working: true,
		Ask:     &bridge.LiveAsk{ID: "q2", Title: "Allow Bash?", Options: []bridge.LiveOption{{Key: "allow", Label: "Allow"}}},
	}})
	m.Draft.Set("note")
	m.Send()
	args = waitCh(t, sent, "approval send")
	fn = waitCh(t, posts, "approval result")
	fn()
	if _, ok := args["ask"]; ok {
		t.Fatalf("approval send carried ask identity: %v", args)
	}
}

func TestAskAnswerDeduplicatesAndChecksTarget(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	m.request = func(ctx context.Context, op string, args any, out any) error { return nil }
	posts := make(chan func(), 16)
	m.post = func(fn func()) { posts <- fn }
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	fn := waitCh(t, posts, "subscribe result")
	fn()

	var mu sync.Mutex
	var calls []map[string]any
	var controlErr error
	entered := make(chan struct{}, 8)
	release := make(chan struct{})
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op != "live.control" {
			return nil
		}
		if a, ok := args.(map[string]any); ok {
			mu.Lock()
			calls = append(calls, a)
			mu.Unlock()
		}
		entered <- struct{}{}
		<-release
		mu.Lock()
		err := controlErr
		mu.Unlock()
		return err
	}
	ask1 := &bridge.LiveAsk{
		ID:    "ask-1",
		Title: "Allow Bash?",
		Body:  []string{"git push"},
		Options: []bridge.LiveOption{
			{Key: "allow", Label: "Allow"},
			{Key: "deny", Label: "Deny"},
		},
	}
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: &bridge.LiveState{Working: true, Ask: ask1}})
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if !tt.HasText("Allow Bash?") || !tt.HasText("Allow") {
		t.Fatalf("ask card wrong: %q", tt.Texts())
	}
	if _, ok := tt.Find(i18n.T("chat.askSkip")); ok {
		t.Fatalf("deny card showed skip: %q", tt.Texts())
	}
	if err := tt.Click("Allow"); err != nil {
		t.Fatalf("allow not clickable: %v", err)
	}
	waitCh(t, entered, "answer request")
	m.AnswerAsk("ask-1", "allow")
	m.AnswerAsk("ask-1", "deny")
	m.AnswerAsk("ask-old", "allow")
	m.AnswerAsk("ask-1", "not-an-option")
	mu.Lock()
	if len(calls) != 1 {
		t.Fatalf("duplicate or wrong-target answers sent: %v", calls)
	}
	mu.Unlock()
	if !m.Live.Peek().AnswerPending {
		t.Fatal("answer pending state not set")
	}
	release <- struct{}{}
	fn = waitCh(t, posts, "answer result")
	fn()
	if !m.Live.Peek().AnswerPending {
		t.Fatal("answer lock dropped before the card changed")
	}
	m.AnswerAsk("ask-1", "allow")
	mu.Lock()
	if len(calls) != 1 {
		t.Fatalf("answered card accepted a second submission: %v", calls)
	}
	mu.Unlock()

	ask2 := &bridge.LiveAsk{
		ID:      "ask-2",
		Title:   "New question",
		Options: []bridge.LiveOption{{Key: "yes", Label: "Yes"}},
	}
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: &bridge.LiveState{Working: true, Ask: ask2}})
	tt.Frame()
	if m.Live.Peek().AnswerPending || !tt.HasText("New question") {
		t.Fatalf("ask-2 not reset: live=%+v texts=%q", m.Live.Peek(), tt.Texts())
	}
	if _, ok := tt.Find(i18n.T("chat.askSkip")); !ok {
		t.Fatalf("ask-2 skip missing: %q", tt.Texts())
	}
	mu.Lock()
	controlErr = &bridge.APIError{Code: "NOT_FOUND", Message: "gone"}
	mu.Unlock()
	if err := tt.Click(i18n.T("chat.askSkip")); err != nil {
		t.Fatalf("skip not clickable: %v", err)
	}
	waitCh(t, entered, "skip request")
	release <- struct{}{}
	fn = waitCh(t, posts, "skip result")
	fn()
	wantErr := i18n.T("chat.askNotOpen")
	if m.Live.Peek().AnswerErr != wantErr || m.Live.Peek().AnswerPending {
		t.Fatalf("skip error state = %+v", m.Live.Peek())
	}
	tt.Frame()
	if !tt.HasText(fmt.Sprintf(i18n.T("chat.askFailed"), wantErr)) {
		t.Fatalf("skip error not shown: %q", tt.Texts())
	}
	mu.Lock()
	controlErr = nil
	mu.Unlock()
	if err := tt.Click("Yes"); err != nil {
		t.Fatalf("yes not clickable: %v", err)
	}
	waitCh(t, entered, "yes request")
	release <- struct{}{}
	fn = waitCh(t, posts, "yes result")
	fn()
	mu.Lock()
	if len(calls) != 3 {
		t.Fatalf("control calls = %v", calls)
	}
	last := calls[2]
	if last["op"] != "answer" || last["id"] != "ask-2" || last["key"] != "yes" || last["taskId"] != "t1" || last["tabId"] != "tab1" {
		t.Fatalf("control args = %v", last)
	}
	first := calls[0]
	if first["op"] != "answer" || first["id"] != "ask-1" || first["key"] != "allow" || first["taskId"] != "t1" || first["tabId"] != "tab1" {
		t.Fatalf("first control args = %v", first)
	}
	if calls[1]["id"] != "ask-2" || calls[1]["key"] != "deny" {
		t.Fatalf("skip control args = %v", calls[1])
	}
	mu.Unlock()
	m.applyLiveUpdate(bridge.LiveUpdate{TaskID: "t1", TabID: "tab1", Live: nil})
	tt.Frame()
	if tt.HasText("New question") || m.Live.Peek().AnswerPending {
		t.Fatalf("ask card stayed after close: %+v", m.Live.Peek())
	}
}
