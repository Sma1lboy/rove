package chat

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func persistedTestApp(t *testing.T, dir string) *state.App {
	t.Helper()
	app := testApp()
	app.StateDir = dir
	return app
}

func TestChatDraftAndAttachmentsPersistAcrossRestart(t *testing.T) {
	i18n.Set("zh")
	dir := t.TempDir()
	app := persistedTestApp(t, dir)
	m := New(app)
	m.Select("t1")
	m.SetDraft("还没发出去")
	m.AddAttachment(feature.Attachment{ID: "a1", Name: "notes.txt", Path: "/tmp/notes.txt", Kind: "file"})

	app2 := persistedTestApp(t, dir)
	app2.Selected.Set("t1")
	m2 := New(app2)
	m2.Select("t1")
	if got := m2.Draft.Peek(); got != "还没发出去" {
		t.Fatalf("restored draft = %q", got)
	}
	atts := m2.Attachments.Peek()
	if len(atts) != 1 || atts[0].Path != "/tmp/notes.txt" || atts[0].Name != "notes.txt" {
		t.Fatalf("restored attachments = %+v", atts)
	}
	m2.SetDraft("")
	m2.RemoveAttachment("a1")

	app3 := persistedTestApp(t, dir)
	app3.Selected.Set("t1")
	m3 := New(app3)
	m3.Select("t1")
	if got := m3.Draft.Peek(); got != "" {
		t.Fatalf("cleared draft came back: %q", got)
	}
	if len(m3.Attachments.Peek()) != 0 {
		t.Fatalf("removed attachment came back: %+v", m3.Attachments.Peek())
	}
}

func TestChatOutboxPersistsOnceAndAttachmentsAcrossRestart(t *testing.T) {
	i18n.Set("zh")
	dir := t.TempDir()
	app := persistedTestApp(t, dir)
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
	m.SetDraft("hello")
	m.AddAttachment(feature.Attachment{ID: "att-1", Name: "notes.txt", Path: "/tmp/notes.txt", Kind: "file"})
	m.Send()
	fn := waitCh(t, posts, "first failure")
	fn()
	entries := m.Entries.Peek()
	if len(entries) != 1 || !entries[0].Failed || !entries[0].Uncertain || entries[0].once == "" {
		t.Fatalf("first failed entry = %+v", entries)
	}
	firstOnce := entries[0].once
	raw, err := os.ReadFile(filepath.Join(dir, "chat-state.json"))
	if err != nil {
		t.Fatalf("chat state missing: %v", err)
	}
	var saved persistedChat
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatalf("chat state json: %v", err)
	}
	outbox := saved.OutboxForTest()
	if len(outbox) != 1 || outbox[0].Once != firstOnce || len(outbox[0].Attachments) != 1 {
		t.Fatalf("persisted outbox = %+v", outbox)
	}

	app2 := persistedTestApp(t, dir)
	app2.Selected.Set("t1")
	m2 := New(app2)
	m2.Select("t1")
	blockSubscribe(t, m2, nil)
	m2.applyRead(historyOf())
	app2.Conn.Set(state.Conn{Status: state.Open})
	posts2 := make(chan func(), 8)
	m2.post = func(fn func()) { posts2 <- fn }
	restored := m2.Entries.Peek()
	if len(restored) != 1 || !restored[0].Failed || !restored[0].Uncertain || restored[0].once != firstOnce {
		t.Fatalf("restored outbox = %+v", restored)
	}
	if restored[0].Prompt != "hello\nfiles[0]: /tmp/notes.txt" {
		t.Fatalf("restored prompt = %q", restored[0].Prompt)
	}
	if len(restored[0].Attachments) != 1 || restored[0].Attachments[0].Path != "/tmp/notes.txt" {
		t.Fatalf("restored attachments = %+v", restored[0].Attachments)
	}
	var retriedOnce string
	m2.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		retriedOnce = once
		return bridge.SendReply{Delivered: true}, nil
	}
	m2.RetryUnsent(restored[0].Key)
	fn = waitCh(t, posts2, "retry result")
	fn()
	if retriedOnce != firstOnce {
		t.Fatalf("restored retry once = %q, want %q", retriedOnce, firstOnce)
	}
}

func TestInFlightSendRestoresAsUnconfirmed(t *testing.T) {
	i18n.Set("zh")
	dir := t.TempDir()
	app := persistedTestApp(t, dir)
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf())
	app.Conn.Set(state.Conn{Status: state.Open})
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	entered := make(chan struct{})
	release := make(chan struct{})
	m.sendOnce = func(id, text, once string) (bridge.SendReply, error) {
		close(entered)
		<-release
		return bridge.SendReply{}, &bridge.APIError{Code: "UNCONFIRMED", Message: "maybe"}
	}
	m.SetDraft("in flight")
	m.Send()
	waitCh(t, entered, "send start")

	app2 := persistedTestApp(t, dir)
	app2.Selected.Set("t1")
	m2 := New(app2)
	m2.Select("t1")
	restored := m2.Entries.Peek()
	if len(restored) != 1 || !restored[0].Failed || !restored[0].Uncertain || restored[0].once == "" {
		t.Fatalf("in-flight restore = %+v", restored)
	}
	if restored[0].Text.Peek() != "in flight" {
		t.Fatalf("in-flight text = %q", restored[0].Text.Peek())
	}
	close(release)
	fn := waitCh(t, posts, "original result")
	fn()
}

func TestSendFailureReasonUsesLocalizedCopy(t *testing.T) {
	i18n.Set("zh")
	run := func(t *testing.T, reply bridge.SendReply, err error) string {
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
		m.sendOnce = func(id, text, once string) (bridge.SendReply, error) { return reply, err }
		m.SetDraft("hello")
		m.Send()
		fn := waitCh(t, posts, "send result")
		fn()
		entries := m.Entries.Peek()
		if len(entries) != 1 {
			t.Fatalf("entries = %+v", entries)
		}
		return entries[0].Reason
	}
	t.Run("api error hides internal message", func(t *testing.T) {
		got := run(t, bridge.SendReply{}, errors.New("connection lost"))
		if got != i18n.T("chat.notArrived") || strings.Contains(got, "connection lost") {
			t.Fatalf("reason = %q", got)
		}
	})
	t.Run("reply reason keeps original prefix", func(t *testing.T) {
		got := run(t, bridge.SendReply{Delivered: false, Reason: "engine is gone"}, nil)
		want := "没发出去：engine is gone"
		if got != want {
			t.Fatalf("reason = %q, want %q", got, want)
		}
	})
}

func (p persistedChat) OutboxForTest() []persistedUnsent {
	for _, list := range p.Outbox {
		return list
	}
	return nil
}
