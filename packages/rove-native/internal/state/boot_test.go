package state

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
)

func bootTestApp(t *testing.T) *App {
	t.Helper()
	return New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "", "new-session")
}

func tasksPayload(ids ...string) Payload {
	tasks := make([]Task, len(ids))
	for i, id := range ids {
		tasks[i] = Task{ID: id, Label: id}
	}
	return Payload{Tasks: tasks}
}

func applyIDs(app *App, ids ...string) {
	app.applyPayload(tasksPayload(ids...))
}

func TestBootReopensLastSession(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	first := bootTestApp(t)
	applyIDs(first, "t1", "t2")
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
	applyIDs(second, "t1", "t2")
	if second.Selected.Peek() != "t2" || second.Page.Peek() != "" {
		t.Fatalf("after tasks selected=%q page=%q", second.Selected.Peek(), second.Page.Peek())
	}
}

func TestBootDeletedSessionWithTasksShowsNewSession(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ROVE_NATIVE_STATE_DIR", dir)
	first := bootTestApp(t)
	applyIDs(first, "t1")
	first.Select("t1")
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	applyIDs(second, "t2")
	if second.Selected.Peek() != "t1" {
		t.Fatalf("stale selection cleared before it was ever live: %q", second.Selected.Peek())
	}
	if second.Page.Peek() != "new-session" {
		t.Fatalf("page = %q, want new-session", second.Page.Peek())
	}
}

func TestBootDeletedLastSessionShowsWelcome(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ROVE_NATIVE_STATE_DIR", dir)
	first := bootTestApp(t)
	applyIDs(first, "t1")
	first.Select("t1")
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	applyIDs(second)
	if second.Selected.Peek() != "t1" {
		t.Fatalf("stale selection cleared: %q", second.Selected.Peek())
	}
	if second.Page.Peek() != "" {
		t.Fatalf("page = %q, want welcome chat page", second.Page.Peek())
	}
}

func TestBootFirstOpenShowsWelcome(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	if app.Loaded.Peek() {
		t.Fatal("loaded before first payload")
	}
	if app.Selected.Peek() != "" || app.Page.Peek() != "" {
		t.Fatalf("first open selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
	applyIDs(app)
	if !app.Loaded.Peek() {
		t.Fatal("not loaded after first payload")
	}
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
	applyIDs(first, "t1")
	first.Select("t1")
	first.Page.Set("new-session")
	tt.Frame()
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	if second.Page.Peek() != "new-session" || second.Selected.Peek() != "t1" {
		t.Fatalf("restored page=%q selected=%q", second.Page.Peek(), second.Selected.Peek())
	}
	applyIDs(second, "t1")
	if second.Page.Peek() != "new-session" || second.Selected.Peek() != "t1" {
		t.Fatalf("after tasks page=%q selected=%q", second.Page.Peek(), second.Selected.Peek())
	}
}

func TestBootExistingTasksWithoutSelectionShowsNewSession(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	applyIDs(app, "t1")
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
	applyIDs(app, "t1")
	app.Select("t1")
	app.applyPayload(Payload{Tasks: []Task{
		{ID: "t2", Label: "Two"},
		{ID: "t1", Label: "One", Deleting: true},
	}})
	if app.Selected.Peek() != "" || app.Page.Peek() != "new-session" {
		t.Fatalf("selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
}

func TestReconnectFirstEmptyPacketKeepsSelection(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	applyIDs(app, "t1", "t2")
	app.Select("t1")
	app.beginSync()
	applyIDs(app)
	if app.Selected.Peek() != "t1" {
		t.Fatalf("first reconnect packet cleared selection: %q", app.Selected.Peek())
	}
	applyIDs(app, "t1", "t2")
	if app.Selected.Peek() != "t1" || app.Page.Peek() != "" {
		t.Fatalf("after reconnect selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
	applyIDs(app, "t2")
	if app.Selected.Peek() != "" || app.Page.Peek() != "new-session" {
		t.Fatalf("real deletion selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
}

func TestReconnectIncompleteFirstPacketThenSelectedReturns(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := bootTestApp(t)
	defer app.Close()
	applyIDs(app, "t1", "t2")
	app.Select("t1")
	app.beginSync()
	applyIDs(app, "t2")
	if app.Selected.Peek() != "t1" {
		t.Fatalf("incomplete first packet cleared selection: %q", app.Selected.Peek())
	}
	if app.Page.Peek() != "new-session" {
		t.Fatalf("page = %q, want new-session while selected missing", app.Page.Peek())
	}
	applyIDs(app, "t1", "t2")
	if app.Selected.Peek() != "t1" || app.Page.Peek() != "" {
		t.Fatalf("recovered selected=%q page=%q", app.Selected.Peek(), app.Page.Peek())
	}
}

func TestBootWritesOnlyOnChangeOffCaller(t *testing.T) {
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	gate := make(chan struct{})
	writes := make(chan bootState, 4)
	old := writeBootState
	writeBootState = func(dir string, st bootState) {
		<-gate
		writes <- st
	}
	t.Cleanup(func() { writeBootState = old })
	app := bootTestApp(t)
	applyIDs(app, "t1")
	applyIDs(app, "t1")
	applyIDs(app, "t1")
	close(gate)
	app.Close()
	if len(writes) != 1 {
		t.Fatalf("boot writes = %d, want 1", len(writes))
	}
	st := <-writes
	if st.Page != "new-session" || st.Selected != "" {
		t.Fatalf("written boot state = %+v", st)
	}
}

func TestBootTabPersistsAndUpdates(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ROVE_NATIVE_STATE_DIR", dir)
	first := bootTestApp(t)
	applyIDs(first, "t1", "t2")
	first.Select("t1")
	first.SetBootTab("t1", "tab-2")
	first.Close()

	second := bootTestApp(t)
	defer second.Close()
	if second.Selected.Peek() != "t1" || second.BootTab("t1") != "tab-2" {
		t.Fatalf("restored selected=%q tab=%q", second.Selected.Peek(), second.BootTab("t1"))
	}
	if second.BootTab("t2") != "" {
		t.Fatalf("tab leaked to other task: %q", second.BootTab("t2"))
	}
	applyIDs(second, "t1", "t2")
	second.SetBootTab("t1", "tab-1")
	second.Select("t2")
	if second.BootTab("t1") != "" {
		t.Fatalf("old task tab still exposed after switch: %q", second.BootTab("t1"))
	}
	second.SetBootTab("t2", "tab-9")
	second.Close()
	third := bootTestApp(t)
	defer third.Close()
	if third.Selected.Peek() != "t2" || third.BootTab("t2") != "tab-9" {
		t.Fatalf("third selected=%q tab=%q", third.Selected.Peek(), third.BootTab("t2"))
	}
}
