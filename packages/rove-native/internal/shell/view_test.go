package shell

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestPagesPanelsCommandsAndSidebar(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")

	reg := &feature.Registry{}
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) {
		ui.Text("sidebar-slot")
	})
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "settings", Title: func() string { return "Settings" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-settings")
	}})
	reg.AddPanel(feature.Panel{ID: "info", Title: func() string { return "Info" }, Icon: "layout-sidebar-right", View: func(app *state.App, r *feature.Registry) {
		ui.Text("panel-info")
	}})
	reg.AddPanel(feature.Panel{ID: "other", Title: func() string { return "Other" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("panel-other")
	}})
	reg.AddCommand(feature.Command{
		ID:    "toggle-sidebar",
		Title: func() string { return "Toggle sidebar" },
		Run:   func(app *state.App) { app.SidebarOpen.Set(!app.SidebarOpen.Peek()) },
	})

	tt := ui.NewTester(View(app, reg), 1200, 800)
	if !tt.HasText("page-default") || tt.HasText("page-settings") {
		t.Fatalf("default page wrong: %q", tt.Texts())
	}
	if !tt.HasText("sidebar-slot") {
		t.Fatal("sidebar slot did not render")
	}
	app.Page.Set("settings")
	tt.Frame()
	if !tt.HasText("page-settings") || tt.HasText("page-default") {
		t.Fatalf("page switch wrong: %q", tt.Texts())
	}
	app.Page.Set("")
	tt.Frame()
	if !tt.HasText("page-default") {
		t.Fatal("empty page did not fall back to default")
	}

	if tt.HasText("panel-info") || tt.HasText("panel-other") {
		t.Fatal("panel rendered while closed")
	}
	app.RightPanel.Set("info")
	tt.Frame()
	if !tt.HasText("panel-info") || !tt.HasText("Info") || tt.HasText("panel-other") {
		t.Fatalf("info panel wrong: %q", tt.Texts())
	}
	app.RightPanel.Set("other")
	tt.Frame()
	if tt.HasText("panel-info") || !tt.HasText("panel-other") || !tt.HasText("Other") {
		t.Fatalf("panel switch wrong: %q", tt.Texts())
	}
	app.RightPanel.Set("")
	tt.Frame()
	if tt.HasText("panel-other") {
		t.Fatal("panel still visible after close")
	}

	app.PaletteOpen.Set(true)
	tt.Frame()
	if !tt.HasText("Toggle sidebar") {
		t.Fatalf("command palette missing command: %q", tt.Texts())
	}
	app.PaletteOpen.Set(false)
	tt.Frame()
	cmd, ok := reg.Command("toggle-sidebar")
	if !ok {
		t.Fatal("command missing")
	}
	cmd.Run(app)
	tt.Frame()
	if tt.HasText("sidebar-slot") {
		t.Fatal("sidebar still visible after toggle command")
	}
	app.SidebarOpen.Set(true)
	tt.Frame()
	if !tt.HasText("sidebar-slot") {
		t.Fatal("sidebar did not come back")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}
