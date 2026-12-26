package bridge

import (
	"encoding/json"
	"testing"
)

func TestDecodeTasksPayload(t *testing.T) {
	raw := `{"rev":3,"tasks":[
		{"id":"t1","title":"Tidy the sidebar","label":"Tidy the sidebar","branch":"feat/x","repo":"/tmp/fixture-repo",
		 "status":"done","group":"ready-for-review","rank":1,"order":2,"pinned":true,
		 "rowStatus":{"kind":"running","since":1700000000000},
		 "activity":{"state":"running","forMs":1234},
		 "engine":{"id":"claude","name":"Claude"},
		 "createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-02T00:00:00Z"},
		{"id":"t2","title":"Scratch","label":"Scratch","repo":"","noProject":true,"group":"waiting-on-you","rank":2}
	]}`
	var p TasksPayload
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	if len(p.Tasks) != 2 || p.Rev != 3 {
		t.Fatalf("payload = %+v", p)
	}
	first := p.Tasks[0]
	if first.Name() != "Tidy the sidebar" || !first.Pinned || first.Order == nil || *first.Order != 2 {
		t.Fatalf("first task = %+v", first)
	}
	if first.RowStatus == nil || first.RowStatus.Kind != "running" {
		t.Fatalf("row status = %+v", first.RowStatus)
	}
	if first.Engine == nil || first.Engine.Name != "Claude" {
		t.Fatalf("engine = %+v", first.Engine)
	}
	if p.Tasks[1].Name() != "Scratch" || !p.Tasks[1].NoProject || p.Tasks[1].RowStatus != nil {
		t.Fatalf("second task = %+v", p.Tasks[1])
	}
}

func TestDecodeTasksPayloadGates(t *testing.T) {
	raw := `{"rev":4,"tasks":[],"gates":[{
		"id":"g-1","taskId":"t1","tabId":"tab-1","question":"Which way?",
		"options":[{"key":"a","label":"First","detail":"Quick"},{"key":"b","label":"Second"}],
		"recommended":"a","context":"Some context","group":"grp","status":"open",
		"held":true,"createdAt":"2026-01-01T00:00:00Z","label":"Task"
	}]}`
	var p TasksPayload
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	if len(p.Gates) != 1 {
		t.Fatalf("gates = %+v", p.Gates)
	}
	g := p.Gates[0]
	if g.ID != "g-1" || g.TaskID != "t1" || g.Question != "Which way?" || g.Recommended != "a" || g.Group != "grp" || !g.Held {
		t.Fatalf("gate = %+v", g)
	}
	if len(g.Options) != 2 || g.Options[0].Key != "a" || g.Options[0].Detail != "Quick" || g.Options[1].Label != "Second" {
		t.Fatalf("options = %+v", g.Options)
	}
}

func TestDecodeTranscriptUpdateStreamingTail(t *testing.T) {
	raw := `{"taskId":"t1","tab":"tab-1","source":"history",
		"history":{"sessionId":"s1","firstIndex":10,"totalMessages":12,"messages":[
			{"role":"assistant","index":11,"blocks":[
				{"type":"thinking","text":"hmm"},
				{"type":"tool_call","callId":"c1","name":"Bash","input":{"command":"git status"}},
				{"type":"tool_result","callId":"c1","output":[{"type":"text","text":"ok"}]},
				{"type":"text","text":"Here is **the** answer"}
			]}
		]},
		"cursor":"cur-1","olderCursor":"older-1"}`
	var ev TranscriptUpdate
	if err := json.Unmarshal([]byte(raw), &ev); err != nil {
		t.Fatal(err)
	}
	if ev.TaskID != "t1" || ev.Tab != "tab-1" || ev.Source != "history" || ev.Reset {
		t.Fatalf("envelope = %+v", ev)
	}
	if ev.History == nil || ev.History.FirstIndex != 10 || len(ev.History.Messages) != 1 {
		t.Fatalf("history = %+v", ev.History)
	}
	msg := ev.History.Messages[0]
	if msg.Index == nil || *msg.Index != 11 || len(msg.Blocks) != 4 {
		t.Fatalf("message = %+v", msg)
	}
	if string(msg.Blocks[1].Input) != `{"command":"git status"}` {
		t.Fatalf("tool input = %s", msg.Blocks[1].Input)
	}
	if ev.Cursor == nil || *ev.Cursor != "cur-1" || ev.OlderCursor == nil || *ev.OlderCursor != "older-1" {
		t.Fatalf("cursors = %v %v", ev.Cursor, ev.OlderCursor)
	}
}

func TestConfigFromURL(t *testing.T) {
	cfg, err := ParseConfig("http://127.0.0.1:47811/#token=abc_123", "")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.URL != "ws://127.0.0.1:47811/ws" || cfg.Token != "abc_123" {
		t.Fatalf("cfg = %+v", cfg)
	}
	cfg, err = ParseConfig("ws://127.0.0.1:47811/?token=from-url", "from-env")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.URL != "ws://127.0.0.1:47811/ws" || cfg.Token != "from-env" {
		t.Fatalf("cfg = %+v", cfg)
	}
	cfg, err = ParseConfig("http://example.test/custom?x=1#token=t", "")
	if err != nil || cfg.URL != "ws://example.test/custom?x=1" {
		t.Fatalf("cfg = %+v err = %v", cfg, err)
	}
	if _, err := ParseConfig("ftp://example.test/?token=secret", ""); err == nil {
		t.Fatal("ftp accepted")
	}
}
