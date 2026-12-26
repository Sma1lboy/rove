package chat

import (
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func TestBotChatDayLabelsFollowThirtyMinuteGap(t *testing.T) {
	i18n.Set("zh")
	now := time.Now()
	at := func(h, min int) string {
		return time.Date(now.Year(), now.Month(), now.Day(), h, min, 0, 0, now.Location()).Format(time.RFC3339)
	}
	app := testApp()
	app.Selected.Set("t1")
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "Bot", Connector: "bot-chat"}})
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(
		blockMsg("user", 0, at(5, 20), bridge.RawBlock{Type: "text", Text: "one"}),
		blockMsg("assistant", 1, at(5, 40), bridge.RawBlock{Type: "text", Text: "two"}),
		blockMsg("assistant", 2, at(6, 30), bridge.RawBlock{Type: "text", Text: "three"}),
	))
	entries := m.Entries.Peek()
	if len(entries) != 3 {
		t.Fatalf("entries = %d", len(entries))
	}
	if got := entries[0].DayLabel.Peek(); got != "今天 05:20" {
		t.Fatalf("first label = %q", got)
	}
	if got := entries[1].DayLabel.Peek(); got != "" {
		t.Fatalf("second label = %q, want empty", got)
	}
	if got := entries[2].DayLabel.Peek(); got != "今天 06:30" {
		t.Fatalf("third label = %q", got)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if !tt.HasText("今天 05:20") || !tt.HasText("今天 06:30") {
		t.Fatalf("day labels missing from view: %q", tt.Texts())
	}
	got := dayLabelAt(mustParse(t, at(5, 20)), now, "en")
	if got != "Today 05:20" {
		t.Fatalf("english label = %q", got)
	}
}

func TestNonBotChatHidesDayLabels(t *testing.T) {
	i18n.Set("zh")
	now := time.Now()
	ts := time.Date(now.Year(), now.Month(), now.Day(), 5, 20, 0, 0, now.Location()).Format(time.RFC3339)
	app := testApp()
	app.Selected.Set("t1")
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "Code", Connector: "code"}})
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(
		blockMsg("user", 0, ts, bridge.RawBlock{Type: "text", Text: "hello"}),
		blockMsg("assistant", 1, ts, bridge.RawBlock{Type: "text", Text: "hi"}),
	))
	if got := m.Entries.Peek()[0].DayLabel.Peek(); got != "今天 05:20" {
		t.Fatalf("entry day label = %q", got)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText("今天 05:20") {
		t.Fatalf("non-bot chat shows day label: %q", tt.Texts())
	}
}

func mustParse(t *testing.T, raw string) time.Time {
	t.Helper()
	ts, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		t.Fatal(err)
	}
	return ts
}
