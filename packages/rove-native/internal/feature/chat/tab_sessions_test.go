package chat

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type reqRecord struct {
	op   string
	args map[string]any
}

func hasEntry(list []*Entry, text string) bool {
	for _, e := range list {
		if e.Text != nil && e.Text.Peek() == text {
			return true
		}
	}
	return false
}

func runPosts(t *testing.T, posts <-chan func(), cond func() bool, what string) {
	t.Helper()
	deadline := time.After(2 * time.Second)
	for {
		if cond() {
			return
		}
		select {
		case fn := <-posts:
			fn()
		case <-time.After(10 * time.Millisecond):
		case <-deadline:
			t.Fatalf("timed out waiting for %s", what)
		}
	}
}

func TestTabSessionsKeepDraftsSendsAndAnswersApart(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	app.Conn.Set(state.Conn{Status: state.Open})
	m := New(app)
	posts := make(chan func(), 128)
	m.post = func(fn func()) { posts <- fn }

	var mu sync.Mutex
	var reqs []reqRecord
	m.request = func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		cp := map[string]any{}
		for k, v := range am {
			cp[k] = v
		}
		mu.Lock()
		reqs = append(reqs, reqRecord{op: op, args: cp})
		mu.Unlock()
		tab, _ := cp["tab"].(string)
		if tab == "" {
			tab, _ = cp["tabId"].(string)
		}
		switch op {
		case "output.read":
			if r, ok := out.(*bridge.TranscriptRead); ok {
				*r = historyOf(textMessage("assistant", 0, "history "+tab))
			}
		case "transcript.subscribe":
			return nil
		case "live.subscribe":
			if r, ok := out.(*bridge.LiveSubscribeReply); ok && tab == "tab-2" {
				r.Live = &bridge.LiveState{Ask: &bridge.LiveAsk{
					ID: "ask-2", Question: true,
					Options: []bridge.LiveOption{{Key: "allow", Label: "Allow"}},
				}}
			}
		case "live.control":
			return nil
		case "tab.send":
			if r, ok := out.(*bridge.SendReply); ok {
				*r = bridge.SendReply{Delivered: true}
			}
		}
		return nil
	}
	hasReq := func(op, key, val string) bool {
		mu.Lock()
		defer mu.Unlock()
		for _, r := range reqs {
			if r.op == op {
				if key == "" {
					return true
				}
				if v, _ := r.args[key].(string); v == val {
					return true
				}
			}
		}
		return false
	}
	countReq := func(op string) int {
		mu.Lock()
		defer mu.Unlock()
		n := 0
		for _, r := range reqs {
			if r.op == op {
				n++
			}
		}
		return n
	}

	m.SelectTab("t1", "tab-1")
	runPosts(t, posts, func() bool {
		return m.Status.Peek() == StatusReady && len(m.Entries.Peek()) == 1 && m.Entries.Peek()[0].Text.Peek() == "history tab-1"
	}, "tab-1 history")
	if !hasReq("output.read", "tab", "tab-1") {
		t.Fatalf("output.read missing tab-1: %+v", reqs)
	}
	runPosts(t, posts, func() bool { return hasReq("transcript.subscribe", "tab", "tab-1") }, "tab-1 subscribe")
	m.SetDraft("draft one")

	m.SelectTab("t1", "tab-2")
	runPosts(t, posts, func() bool {
		return m.Status.Peek() == StatusReady && len(m.Entries.Peek()) == 1 && m.Entries.Peek()[0].Text.Peek() == "history tab-2"
	}, "tab-2 history")
	if m.Draft.Peek() != "" {
		t.Fatalf("tab-2 draft leaked from tab-1: %q", m.Draft.Peek())
	}
	if !hasReq("output.read", "tab", "tab-2") {
		t.Fatalf("output.read missing tab-2: %+v", reqs)
	}
	runPosts(t, posts, func() bool { return hasReq("transcript.unsubscribe", "tab", "tab-1") }, "tab-1 unsubscribe")
	runPosts(t, posts, func() bool { return hasReq("transcript.subscribe", "tab", "tab-2") }, "tab-2 subscribe")
	m.SetDraft("draft two")

	m.SelectTab("t1", "tab-1")
	runPosts(t, posts, func() bool { return m.Status.Peek() == StatusReady }, "back to tab-1")
	if m.Draft.Peek() != "draft one" {
		t.Fatalf("tab-1 draft = %q, want draft one", m.Draft.Peek())
	}
	m.Send()
	runPosts(t, posts, func() bool {
		return !m.Sending.Peek() && hasReq("tab.send", "tabId", "tab-1")
	}, "tab-1 send")
	if !hasEntry(m.Entries.Peek(), "draft one") || hasEntry(m.Entries.Peek(), "draft two") {
		t.Fatalf("tab-1 entries = %+v", m.Entries.Peek())
	}

	m.SelectTab("t1", "tab-2")
	runPosts(t, posts, func() bool { return m.Status.Peek() == StatusReady }, "back to tab-2")
	if m.Draft.Peek() != "draft two" {
		t.Fatalf("tab-2 draft = %q, want draft two", m.Draft.Peek())
	}
	m.Send()
	runPosts(t, posts, func() bool {
		return !m.Sending.Peek() && hasReq("tab.send", "tabId", "tab-2")
	}, "tab-2 send")
	if !hasEntry(m.Entries.Peek(), "draft two") || hasEntry(m.Entries.Peek(), "draft one") {
		t.Fatalf("tab-2 entries = %+v", m.Entries.Peek())
	}

	runPosts(t, posts, func() bool {
		lv := m.Live.Peek()
		return lv.Live != nil && lv.Live.Ask != nil && lv.Live.Ask.ID == "ask-2"
	}, "tab-2 live ask")
	m.AnswerAsk("ask-2", "allow")
	runPosts(t, posts, func() bool { return hasReq("live.control", "tabId", "tab-2") }, "tab-2 answer")
	if countReq("transcript.subscribe") < 2 {
		t.Fatalf("expected per-tab subscribe calls: %+v", reqs)
	}
}

func TestLegacyTaskOnlyChatStateReadsForFirstTab(t *testing.T) {
	i18n.Set("zh")
	dir := t.TempDir()
	old := map[string]any{
		"version": 1,
		"drafts":  map[string]string{"t1": "旧草稿"},
		"attachments": map[string][]feature.Attachment{
			"t1": {{ID: "a1", Name: "old.txt", Path: "/tmp/old.txt"}},
		},
		"outbox": map[string][]persistedUnsent{
			"t1": {{Key: "p:1", Text: "旧未发", Prompt: "旧未发", Failed: true, Reason: "没发出去"}},
		},
	}
	raw, err := json.Marshal(old)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "chat-state.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	app := testApp()
	app.StateDir = dir
	m := New(app)
	m.SelectTab("t1", "tab-1")
	if m.Draft.Peek() != "旧草稿" {
		t.Fatalf("legacy draft = %q", m.Draft.Peek())
	}
	if atts := m.Attachments.Peek(); len(atts) != 1 || atts[0].Path != "/tmp/old.txt" {
		t.Fatalf("legacy attachments = %+v", atts)
	}
	entries := m.Entries.Peek()
	if len(entries) != 1 || entries[0].Text.Peek() != "旧未发" {
		t.Fatalf("legacy outbox = %+v", entries)
	}
	m.SetDraft("新草稿")
	saved, err := os.ReadFile(filepath.Join(dir, "chat-state.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(saved), "t1::tab-1") || strings.Contains(string(saved), `"t1":"`) {
		t.Fatalf("legacy state not migrated to tab key: %s", saved)
	}
	m.SelectTab("t1", "tab-2")
	if m.Draft.Peek() != "" {
		t.Fatalf("legacy draft duplicated on tab-2: %q", m.Draft.Peek())
	}
}

func TestQuestionMovedHoldsFirstSendAndApprovalStaysPlain(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	app.Conn.Set(state.Conn{Status: state.Open})
	m := New(app)
	posts := make(chan func(), 64)
	m.post = func(fn func()) { posts <- fn }
	mu := &sync.Mutex{}
	var sent []map[string]any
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
		case "task.tabs", "transcript.subscribe", "transcript.unsubscribe", "live.subscribe", "context.usage", "live.control":
		}
		return nil
	}
	sends := func() []map[string]any {
		mu.Lock()
		defer mu.Unlock()
		return append([]map[string]any(nil), sent...)
	}
	m.Select("t1")
	runPosts(t, posts, func() bool { return m.Status.Peek() == StatusReady }, "session ready")
	ask := func(id string, question bool) *bridge.LiveState {
		return &bridge.LiveState{Ask: &bridge.LiveAsk{
			ID: id, Question: question,
			Options: []bridge.LiveOption{{Key: "allow", Label: "Allow"}},
		}}
	}
	s := m.current()
	m.applyLiveState(s, ask("ask-1", true), 1)
	m.publish(s)
	m.SetDraft("answer one")
	m.Send()
	runPosts(t, posts, func() bool { return len(sends()) == 1 && !m.Sending.Peek() }, "first question send")
	if got := sends()[0]["ask"]; got != "ask-1" {
		t.Fatalf("ask = %v, want ask-1", got)
	}

	m.SetDraft("answer two")
	m.applyLiveState(s, ask("ask-2", true), 2)
	m.publish(s)
	m.Send()
	if m.QuestionMoved.Peek() != true || m.Draft.Peek() != "answer two" {
		t.Fatalf("question change not held: moved=%v draft=%q", m.QuestionMoved.Peek(), m.Draft.Peek())
	}
	if len(sends()) != 1 {
		t.Fatalf("held press sent: %v", sends())
	}
	m.Send()
	runPosts(t, posts, func() bool { return len(sends()) == 2 && !m.Sending.Peek() }, "second press send")
	if got := sends()[1]["ask"]; got != "ask-2" {
		t.Fatalf("second ask = %v, want ask-2", got)
	}
	if m.QuestionMoved.Peek() {
		t.Fatal("QuestionMoved stayed set after sending")
	}

	m.SetDraft("approval text")
	m.applyLiveState(s, ask("approval-1", false), 3)
	m.publish(s)
	m.Send()
	runPosts(t, posts, func() bool { return len(sends()) == 3 && !m.Sending.Peek() }, "approval send")
	if _, ok := sends()[2]["ask"]; ok {
		t.Fatalf("approval send carried ask: %v", sends()[2])
	}
	if m.QuestionMoved.Peek() {
		t.Fatal("QuestionMoved set for approval")
	}
}
