package state

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
)

func bootTestApp(t *testing.T) *App {
	t.Helper()
	app := New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "", "new-session")
	return app
}

func TestBootReopensLastSession(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	first := bootTestApp(t)
	first.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}, {ID: "t2", Label: "Two"}})
	first.Select("t2")
	if first.Selected.Peek() != "t2" || first.Page.Peek() != "" {
		t.Fatalf("first run selected=%q page=%q", first.Selected.Peek(), first.Page.Peek())
	}
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	if second.Selected.Peek() != "t2" || second.Page.Peek() != "" {
		t.Fatalf("restored selected=%q page=%q", second.Selected.Peek(), second.Page.Peek())
	}
	second.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}, {ID: "t2", Label: "Two"}})
	if second.Selected.Peek() != "t2" || second.Page.Peek() != "" {
		t.Fatalf("after tasks selected=%q page=%q", second.Selected.Peek(), second.Page.Peek())
	}
}

func TestBootDeletedSessionWithTasksShowsNewSession(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ROVE_NATIVE_STATE_DIR", dir)
	first := bootTestApp(t)
	first.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	first.Select("t1")
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	second.ApplyTasks([]bridge.TaskRow{{ID: "t2", Label: "Two"}})
	if second.Selected.Peek() != "" {
		t.Fatalf("stale selection kept: %q", second.Selected.Peek())
	}
	if second.Page.Peek() != "new-session" {
		t.Fatalf("page = %q, want new-session", second.Page.Peek())
	}
}

func TestBootDeletedLastSessionShowsWelcome(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ROVE_NATIVE_STATE_DIR", dir)
	first := bootTestApp(t)
	first.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	first.Select("t1")
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	second.ApplyTasks(nil)
	if second.Selected.Peek() != "" {
		t.Fatalf("stale selection kept: %q", second.Selected.Peek())
	}
	if second.Page.Peek() != "" {
		t.Fatalf("page = %q, want welcome chat page", second.Page.Peek())
	}
}

func TestBootFirstOpenShowsWelcome(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	if app.Selected.Peek() != "" || app.Page.Peek() != "" {
		t.Fatalf("first open selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
	app.ApplyTasks(nil)
	if app.Selected.Peek() != "" || app.Page.Peek() != "" {
		t.Fatalf("empty first open selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
}

func TestBootKeepsNewSessionOpenOverSelection(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	first := bootTestApp(t)
	tt := ui.NewTester(func() {
		first.Attach(ui.Current())
		ui.Box()
	}, 100, 100)
	tt.Frame()
	first.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	first.Select("t1")
	first.Page.Set("new-session")
	tt.Frame()
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	if second.Page.Peek() != "new-session" || second.Selected.Peek() != "t1" {
		t.Fatalf("restored page=%q selected=%q", second.Page.Peek(), second.Selected.Peek())
	}
	second.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	if second.Page.Peek() != "new-session" || second.Selected.Peek() != "t1" {
		t.Fatalf("after tasks page=%q selected=%q", second.Page.Peek(), second.Selected.Peek())
	}
}

func TestBootExistingTasksWithoutSelectionShowsNewSession(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	app.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	if app.Selected.Peek() != "" {
		t.Fatalf("selected first task automatically: %q", app.Selected.Peek())
	}
	if app.Page.Peek() != "new-session" {
		t.Fatalf("page = %q, want new-session", app.Page.Peek())
	}
}

func TestBootDeletingSelectedTaskOpensNewSession(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	app.ApplyTasks([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Select("t1")
	app.ApplyTasks([]bridge.TaskRow{
		{ID: "t2", Label: "Two"},
		{ID: "t1", Label: "One", Deleting: true},
	})
	if app.Selected.Peek() != "" || app.Page.Peek() != "new-session" {
		t.Fatalf("selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
}
