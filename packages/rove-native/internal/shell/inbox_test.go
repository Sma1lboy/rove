package shell

import (
	"path/filepath"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestNewSessionEntryOnlyWhenPageRegistered(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	t.Setenv("ROVE_NATIVE_UI_STATE", filepath.Join(t.TempDir(), "layout.json"))
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("chat-page")
	}})
	tt := ui.NewTester(View(app, reg), 1000, 700)
	if tt.HasText("新建会话") || tt.HasText("New session") {
		t.Fatalf("new session entry shown without page: %q", tt.Texts())
	}
	reg.AddPage(feature.Page{ID: "new-session", Title: func() string { return "New" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("new-session-page")
	}})
	tt2 := ui.NewTester(View(app, reg), 1000, 700)
	if !tt2.HasText("新建会话") {
		t.Fatalf("new session entry missing: %q", tt2.Texts())
	}
	tt2.Click("新建会话")
	tt2.Frame()
	if !tt2.HasText("new-session-page") {
		t.Fatalf("new session page did not open: %q", tt2.Texts())
	}
}

func TestPendingCountMatchesAvailableAttention(t *testing.T) {
	tasks := []bridge.TaskRow{
		{ID: "t1"},
		{ID: "gone", Deleting: true},
		{ID: "t2"},
	}
	rows := []attentionRow{
		{TaskID: "t1", TabID: "tab-1", State: "permission_needed"},
		{TaskID: "t1", TabID: "tab-1", State: "turn_complete", Later: true},
		{TaskID: "gone", TabID: "tab-1", State: "turn_complete"},
		{TaskID: "", State: "decision_needed", GateID: "g1"},
		{TaskID: "", State: "routine_failed"},
		{TaskID: "t2", State: "report_missing"},
	}
	if got := pendingCount(rows, tasks); got != 4 {
		t.Fatalf("pendingCount = %d, want 4", got)
	}
}
