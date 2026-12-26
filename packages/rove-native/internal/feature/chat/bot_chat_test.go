package chat

import (
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type dayTimerCall struct {
	delay time.Duration
	fn    func()
}

func TestBotChatDayLabelsFollowThirtyMinuteGap(t *testing.T) {
	i18n.Set("zh")
	fixed := time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local)
	oldNow := dayNow
	oldTimer := daySetTimer
	dayNow = func() time.Time { return fixed }
	var calls []dayTimerCall
	daySetTimer = func(d time.Duration, fn func()) *time.Timer {
		calls = append(calls, dayTimerCall{delay: d, fn: fn})
		return time.NewTimer(time.Hour)
	}
	defer func() {
		dayNow = oldNow
		daySetTimer = oldTimer
	}()
	at := func(h, min int) string {
		return time.Date(fixed.Year(), fixed.Month(), fixed.Day(), h, min, 0, 0, fixed.Location()).Format(time.RFC3339)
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
	if got := entries[0].DayLabel.Peek(); got != at(5, 20) {
		t.Fatalf("first marker = %q", got)
	}
	if got := entries[1].DayLabel.Peek(); got != "" {
		t.Fatalf("second marker = %q, want empty", got)
	}
	if got := entries[2].DayLabel.Peek(); got != at(6, 30) {
		t.Fatalf("third marker = %q", got)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	tt.Frame()
	if tt.FrameRequested() {
		t.Fatalf("idle bot chat requested another frame")
	}
	if !tt.HasText("今天 05:20") || !tt.HasText("今天 06:30") {
		t.Fatalf("day labels missing from view: %q", tt.Texts())
	}
	if len(calls) != 1 {
		t.Fatalf("want one app-wide day timer, got %d", len(calls))
	}
	if calls[0].delay != 12*time.Hour {
		t.Fatalf("next midnight delay = %v, want 12h", calls[0].delay)
	}
	i18n.Set("en")
	tt.Frame()
	if !tt.HasText("Today 05:20") || !tt.HasText("Today 06:30") {
		t.Fatalf("english day labels missing after locale switch: %q", tt.Texts())
	}
	dayNow = func() time.Time { return fixed.AddDate(0, 0, 1) }
	calls[0].fn()
	tt.Frame()
	if !tt.HasText("Yesterday 05:20") || !tt.HasText("Yesterday 06:30") {
		t.Fatalf("day labels did not update after midnight timer: %q", tt.Texts())
	}
	if len(calls) != 2 || calls[1].delay != 12*time.Hour {
		t.Fatalf("timer was not rescheduled: %+v", calls)
	}
	i18n.Set("zh")
	dayNow = func() time.Time { return fixed.AddDate(0, 0, 2) }
	tt.SetWindowActive(false)
	tt.SetWindowActive(true)
	tt.Frame()
	if !tt.HasText("12月26日 05:20") {
		t.Fatalf("older day label missing after window activation: %q", tt.Texts())
	}
	if len(calls) != 3 {
		t.Fatalf("activation did not reschedule timer: %d", len(calls))
	}
}

func TestNextLocalMidnight(t *testing.T) {
	loc := time.FixedZone("X", 8*3600)
	now := time.Date(2026, 12, 26, 23, 30, 0, 0, loc)
	if got := nextLocalMidnight(now); got != 30*time.Minute {
		t.Fatalf("23:30 delay = %v, want 30m", got)
	}
	midnight := time.Date(2026, 12, 27, 0, 0, 0, 0, loc)
	if got := nextLocalMidnight(midnight); got != 24*time.Hour {
		t.Fatalf("midnight delay = %v, want 24h", got)
	}
	ny, err := time.LoadLocation("America/New_York")
	if err == nil {
		dst := time.Date(2026, 3, 8, 0, 0, 0, 0, ny)
		if got := nextLocalMidnight(dst); got != 23*time.Hour {
			t.Fatalf("DST day delay = %v, want 23h", got)
		}
	}
}

func TestNonBotChatHidesDayLabels(t *testing.T) {
	i18n.Set("zh")
	fixed := time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local)
	oldNow := dayNow
	dayNow = func() time.Time { return fixed }
	defer func() { dayNow = oldNow }()
	ts := time.Date(fixed.Year(), fixed.Month(), fixed.Day(), 5, 20, 0, 0, fixed.Location()).Format(time.RFC3339)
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
	if got := m.Entries.Peek()[0].DayLabel.Peek(); got != ts {
		t.Fatalf("entry marker = %q", got)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	if tt.HasText("今天 05:20") {
		t.Fatalf("non-bot chat shows day label: %q", tt.Texts())
	}
}
