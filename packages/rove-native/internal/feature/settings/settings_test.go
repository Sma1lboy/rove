package settings

import (
	"encoding/json"
	"runtime"
	"strings"
	"testing"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestSnapAccessors(t *testing.T) {
	s := snap{
		values: map[string]json.RawMessage{
			"n":     json.RawMessage(`42`),
			"s":     json.RawMessage(`"hello"`),
			"b":     json.RawMessage(`true`),
			"f":     json.RawMessage(`0.4`),
			"arr":   json.RawMessage(`["a","b"]`),
			"empty": json.RawMessage(`""`),
		},
		options: map[string]json.RawMessage{
			"list":  json.RawMessage(`["x", 2, false]`),
			"range": json.RawMessage(`{"min":10,"max":20}`),
		},
	}
	if got := s.scalarStr("n", ""); got != "42" {
		t.Errorf("scalarStr(n) = %q", got)
	}
	if got := s.str("empty", "fb"); got != "fb" {
		t.Errorf("str(empty) = %q", got)
	}
	if !s.boolv("b", false) {
		t.Error("boolv(b) = false")
	}
	if got := s.intv("n", 0); got != 42 {
		t.Errorf("intv(n) = %d", got)
	}
	if got := s.num("f", 0); got != 0.4 {
		t.Errorf("num(f) = %v", got)
	}
	if got := s.list("arr"); len(got) != 2 || got[1] != "b" {
		t.Errorf("list(arr) = %v", got)
	}
	if got := s.optionList("list"); len(got) != 3 || got[0] != "x" || got[1] != "2" || got[2] != "false" {
		t.Errorf("optionList(list) = %v", got)
	}
	lo, hi := s.optionRange("range", 0, 1)
	if lo != 10 || hi != 20 {
		t.Errorf("optionRange(range) = %v, %v", lo, hi)
	}
	if lo, hi := s.optionRange("missing", 3, 7); lo != 3 || hi != 7 {
		t.Errorf("optionRange(missing) = %v, %v", lo, hi)
	}
}

func TestChordOfKeyEvent(t *testing.T) {
	cases := []struct {
		name string
		ev   ui.KeyEvent
		want string
		ok   bool
	}{
		{"letter", ui.KeyEvent{Key: ui.KeyA}, "a", true},
		{"cmd", ui.KeyEvent{Key: ui.KeyZ, Mods: ui.Super}, "cmd+z", true},
		{"shift", ui.KeyEvent{Key: ui.KeyN, Mods: ui.Shift}, "shift+n", true},
		{"ctrl-alt", ui.KeyEvent{Key: ui.KeyF5, Mods: ui.Ctrl | ui.Alt}, "ctrl+alt+f5", true},
		{"escape", ui.KeyEvent{Key: ui.KeyEscape}, "escape", true},
		{"modifier only", ui.KeyEvent{Key: ui.KeyUnknown, Mods: ui.Shift}, "", false},
	}
	for _, c := range cases {
		got, ok := chordOfKeyEvent(c.ev)
		if ok != c.ok || got != c.want {
			t.Errorf("%s: chordOfKeyEvent = %q, %v; want %q, %v", c.name, got, ok, c.want, c.ok)
		}
	}
}

func TestFeedbackTitle(t *testing.T) {
	if got := feedbackTitle("\n  first line  \nsecond"); got != "first line" {
		t.Errorf("feedbackTitle = %q", got)
	}
	long := strings.Repeat("a", 130)
	got := feedbackTitle(long)
	if len([]rune(got)) != 120 || !strings.HasSuffix(got, "…") {
		t.Errorf("long title = %d runes, %q", len([]rune(got)), got)
	}
}

func testerView(app *state.App) func() {
	return func() {
		ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
			View(app, &feature.Registry{})
		})
	}
}

func testModel(t *testing.T) (*state.App, *model) {
	t.Helper()
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	m := modelFor(app, &feature.Registry{})
	m.snap.Set(snap{
		values: map[string]json.RawMessage{
			"locale":    json.RawMessage(`"zh"`),
			"themeMode": json.RawMessage(`"dark"`),
			"tabStrip":  json.RawMessage(`"never"`),
		},
		options: map[string]json.RawMessage{
			"tabStrip": json.RawMessage(`["never","multipleOnly","always"]`),
		},
	})
	m.loaded.Set(1)
	app.Page.Set("settings")
	return app, m
}

func TestSettingsRendersSectionsAndSearch(t *testing.T) {
	app, m := testModel(t)
	tt := ui.NewTester(testerView(app), 1280, 900)
	tt.Frame()
	if app.SidebarOpen.Get() {
		t.Fatal("opening settings should collapse the shell sidebar")
	}
	if !tt.HasText("通用") || !tt.HasText("语言") || !tt.HasText("标签栏") {
		t.Fatalf("general section missing: %q", tt.Texts())
	}
	m.section.Set("appearance")
	tt.Frame()
	if !tt.HasText("外观") || !tt.HasText("等宽字体") {
		t.Fatalf("appearance section missing: %q", tt.Texts())
	}
	m.section.Set("notifications")
	tt.Frame()
	if !tt.HasText("通知") || !tt.HasText("跨会话") {
		t.Fatalf("notifications section missing: %q", tt.Texts())
	}
	m.query.Set("等宽字体")
	tt.Frame()
	if !tt.HasText("等宽字体") {
		t.Fatalf("search results missing: %q", tt.Texts())
	}
}

func TestPageArgSelectsSection(t *testing.T) {
	app, m := testModel(t)
	app.PageArg.Set("connectors")
	tt := ui.NewTester(testerView(app), 1280, 900)
	tt.Frame()
	if m.section.Peek() != "connectors" {
		t.Fatalf("section = %q, want connectors", m.section.Peek())
	}
	if app.PageArg.Peek() != "" {
		t.Fatalf("PageArg not cleared: %q", app.PageArg.Peek())
	}
}

func TestSidebarRestoredOnLeave(t *testing.T) {
	app, _ := testModel(t)
	view := func() {
		ui.Show(func() bool { return app.Page.Get() == "settings" }, func() {
			ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
				View(app, &feature.Registry{})
			})
		}, func() {
			ui.Text("other page")
		})
	}
	tt := ui.NewTester(view, 1280, 900)
	tt.Frame()
	if app.SidebarOpen.Get() {
		t.Fatal("sidebar should collapse while settings is open")
	}
	app.Page.Set("")
	tt.Frame()
	if !app.SidebarOpen.Get() {
		t.Fatal("sidebar should be restored after leaving settings")
	}
}

func TestSetPrefRollsBackOnFailure(t *testing.T) {
	app, m := testModel(t)
	tt := ui.NewTester(testerView(app), 900, 700)
	tt.Frame()
	m.setPref("locale", "en")
	tt.Frame()
	for i := 0; i < 3000 && m.current().str("locale", "") != "zh"; i++ {
		tt.Frame()
		runtime.Gosched()
	}
	if got := m.current().str("locale", ""); got != "zh" {
		t.Fatalf("locale after failed set = %q, want rollback to zh", got)
	}
}
