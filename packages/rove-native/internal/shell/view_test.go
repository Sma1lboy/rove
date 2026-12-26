package shell

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

func tempLayout(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "layout.json")
	old := layoutFile
	layoutFile = func() (string, error) { return path, nil }
	t.Cleanup(func() { layoutFile = old })
	return path
}

func TestPagesPanelsCommandsAndSidebar(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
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
	if _, ok := tt.Find("Info"); ok {
		t.Fatal("panel toggle shown outside the chat page")
	}
	app.Page.Set("")
	tt.Frame()
	if !tt.HasText("page-default") {
		t.Fatal("empty page did not fall back to default")
	}
	if _, ok := tt.Find("Info"); !ok {
		t.Fatal("panel toggle missing on the chat page")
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

func TestShellPagesPanelsSidebarAndLayout(t *testing.T) {
	i18n.Set("zh")
	path := tempLayout(t)
	if err := saveLayoutTo(path, layoutState{SidebarWidth: 320, PanelWidth: 440}); err != nil {
		t.Fatal(err)
	}
	loaded := loadLayout()
	if loaded.SidebarWidth != 320 || loaded.PanelWidth != 440 {
		t.Fatalf("loaded layout = %+v", loaded)
	}

	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")

	reg := &feature.Registry{}
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) { ui.Text("sidebar-slot") })
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, Icon: "message", View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "settings", Title: func() string { return "Settings" }, Icon: "settings", View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-settings")
	}})
	reg.AddPanel(feature.Panel{ID: "info", Title: func() string { return "Info" }, Icon: "layout-sidebar-right", View: func(app *state.App, r *feature.Registry) {
		ui.Text("panel-info")
	}})
	reg.AddPanel(feature.Panel{ID: "other", Title: func() string { return "Other" }, Icon: "folder", View: func(app *state.App, r *feature.Registry) {
		ui.Text("panel-other")
	}})

	tt := ui.NewTester(View(app, reg), 1200, 800)
	if tt.HasText("Chat") {
		t.Fatalf("default page listed in page nav: %q", tt.Texts())
	}
	if !tt.HasText("Settings") {
		t.Fatalf("registered page missing from nav: %q", tt.Texts())
	}
	if err := tt.Click("Settings"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("page-settings") {
		t.Fatalf("page switch failed: %q", tt.Texts())
	}
	// The loaded sidebar width pushes the workspace right.
	if rect, ok := tt.Find("page-settings"); !ok || rect.X < 300 {
		t.Fatalf("workspace did not respect saved sidebar width: %+v ok=%v", rect, ok)
	}
	if err := tt.Click("page-default"); err == nil {
		t.Fatal("inactive page is clickable")
	}
	if _, ok := tt.Find("Info"); ok {
		t.Fatal("panel toggle shown outside chat page")
	}
	app.Page.Set("")
	tt.Frame()

	if tt.HasText("panel-info") {
		t.Fatal("panel rendered while closed")
	}
	if err := tt.Click("Info"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("panel-info") {
		t.Fatalf("panel did not open from toolbar: %q", tt.Texts())
	}
	if rect, ok := tt.Find("panel-info"); !ok || rect.X < 700 {
		t.Fatalf("panel did not respect saved width: %+v ok=%v", rect, ok)
	}
	if err := tt.Click("Other"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("panel-other") || tt.HasText("panel-info") {
		t.Fatalf("panel toggle switch failed: %q", tt.Texts())
	}
	if err := tt.Click("关闭面板"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if tt.HasText("panel-other") {
		t.Fatal("panel close failed")
	}

	if err := tt.Click("收起侧栏"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if tt.HasText("sidebar-slot") || tt.HasText("Settings") {
		t.Fatalf("sidebar still shown after collapse: %q", tt.Texts())
	}
	if !tt.HasText("展开侧栏") {
		t.Fatalf("no way to bring sidebar back: %q", tt.Texts())
	}
	if err := tt.Click("展开侧栏"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("sidebar-slot") {
		t.Fatal("sidebar did not come back")
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

func TestCollapsedSidebarWaitingDot(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) { ui.Text("sidebar-slot") })
	app.SidebarOpen.Set(false)
	tt := ui.NewTester(View(app, reg), 1200, 800)
	rect, ok := tt.Find("展开侧栏")
	if !ok {
		t.Fatal("expand button missing")
	}
	sample := func() (uint8, uint8, uint8) {
		img := tt.Image()
		x := int(rect.X + 28 - 3 - 3)
		y := int(rect.Y + 3 + 3)
		if x < 0 || y < 0 || x >= img.Bounds().Dx() || y >= img.Bounds().Dy() {
			t.Fatalf("sample point %d,%d out of image %v", x, y, img.Bounds())
		}
		r, g, b, _ := img.At(x, y).RGBA()
		return uint8(r >> 8), uint8(g >> 8), uint8(b >> 8)
	}
	accent := app.Palette.Peek().Accent
	isAccent := func(r, g, b uint8) bool {
		d := func(v, want uint8) int {
			x := int(v) - int(want)
			return x
		}
		return d(r, accent.R) >= -12 && d(r, accent.R) <= 12 &&
			d(g, accent.G) >= -12 && d(g, accent.G) <= 12 &&
			d(b, accent.B) >= -12 && d(b, accent.B) <= 12
	}
	if r, g, b := sample(); isAccent(r, g, b) {
		t.Fatalf("dot endpoint visible without a waiting session: #%02x%02x%02x", r, g, b)
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One", RowStatus: &bridge.RowStatus{Kind: "attention", Reason: "rate_limited", AutoResumes: true}}})
	tt.Frame()
	if r, g, b := sample(); isAccent(r, g, b) {
		t.Fatalf("dot shown for a paused rate-limit session: #%02x%02x%02x", r, g, b)
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One", RowStatus: &bridge.RowStatus{Kind: "needs-input"}}})
	tt.Frame()
	if r, g, b := sample(); !isAccent(r, g, b) {
		t.Fatalf("dot missing for a session waiting on a person: #%02x%02x%02x, want #%02x%02x%02x", r, g, b, accent.R, accent.G, accent.B)
	}
}

func saveLayoutTo(path string, st layoutState) error {
	old := layoutFile
	layoutFile = func() (string, error) { return path, nil }
	defer func() { layoutFile = old }()
	saveLayout(st)
	return nil
}

func TestLayoutDefaultsAndClamps(t *testing.T) {
	tempLayout(t)
	if st := loadLayout(); st.SidebarWidth != sidebarDefaultWidth || st.PanelWidth != panelDefaultWidth {
		t.Fatalf("default layout = %+v", st)
	}
	saveLayout(layoutState{SidebarWidth: 10, PanelWidth: 9999})
	st := loadLayout()
	if st.SidebarWidth != sidebarMinWidth || st.PanelWidth != panelMaxWidth {
		t.Fatalf("clamped layout = %+v", st)
	}
}

func TestTitleBarInsetAndDrag(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) { ui.Text("sidebar-slot") })
	tt := ui.NewTester(View(app, reg), 1200, 800)
	if rect, ok := tt.Find("["); !ok || rect.X > 20 {
		t.Fatalf("wordmark not at the left edge: %+v ok=%v", rect, ok)
	}
	tt.SetTitleBar(ui.TitleBar{Height: 46, Left: 80, Bottom: 30})
	tt.Frame()
	collapse, ok := tt.Find("收起侧栏")
	if !ok {
		t.Fatal("collapse button missing")
	}
	if collapse.X < 88 || collapse.Y < 6 || collapse.Y > 10 {
		t.Fatalf("collapse button does not clear traffic lights: %+v", collapse)
	}
	if brand, ok := tt.Find("["); !ok || brand.X > 20 || brand.Y < 36 {
		t.Fatalf("brand should sit below the title strip: %+v ok=%v", brand, ok)
	}
	tt.Drag(ui.Point{X: 220, Y: 20}, ui.Point{X: 260, Y: 34})
	if tt.WindowDrags() == 0 {
		t.Fatal("title strip is not a window drag handle")
	}
	app.SidebarOpen.Set(false)
	tt.Frame()
	expand, ok := tt.Find("展开侧栏")
	if !ok {
		t.Fatal("expand button missing")
	}
	if expand.X < 88 {
		t.Fatalf("expand button overlaps traffic lights: %+v", expand)
	}
	tt.SetTitleBar(ui.TitleBar{})
	tt.Frame()
	if back, ok := tt.Find("展开侧栏"); !ok || back.X > 20 {
		t.Fatalf("fullscreen expand button still inset: %+v ok=%v", back, ok)
	}
}

func TestPaletteLayoutShortcutsAndSelection(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}, {ID: "t2", Label: "Two"}})
	app.Selected.Set("t1")

	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddCommand(feature.Command{
		ID: "session.previous", Title: func() string { return "Previous session" }, Keywords: "prev",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketLeft}, Run: func(app *state.App) { app.Selected.Set("t1") },
	})
	reg.AddCommand(feature.Command{
		ID: "session.next", Title: func() string { return "Next session" }, Keywords: "next",
		Shortcut: ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketRight}, Run: func(app *state.App) { app.Selected.Set("t2") },
	})
	reg.AddCommand(feature.Command{
		ID: "shell.command-palette", Title: func() string { return "Palette Self" }, Run: func(app *state.App) {},
	})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.PaletteOpen.Set(true)
	tt.Frame()
	if !tt.HasText("Previous session") || !tt.HasText("Next session") {
		t.Fatalf("palette missing commands: %q", tt.Texts())
	}
	if tt.HasText("Palette Self") {
		t.Fatalf("palette listed itself: %q", tt.Texts())
	}
	leftShortcut := shortcutLabel(ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketLeft})
	rightShortcut := shortcutLabel(ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyBracketRight})
	if leftShortcut == "" || rightShortcut == "" || leftShortcut == rightShortcut {
		t.Fatalf("bracket shortcut labels = %q, %q", leftShortcut, rightShortcut)
	}
	if !tt.HasText(leftShortcut) || !tt.HasText(rightShortcut) {
		t.Fatalf("shortcuts missing (%q, %q): %q", leftShortcut, rightShortcut, tt.Texts())
	}
	if !tt.HasText("会话") || !tt.HasText("命令") {
		t.Fatalf("palette sections missing: %q", tt.Texts())
	}
	if !tt.HasText("One") || !tt.HasText("Two") {
		t.Fatalf("palette sessions missing: %q", tt.Texts())
	}
	tt.Key(0, ui.KeyDown)
	tt.Frame()
	tt.Key(0, ui.KeyDown)
	tt.Frame()
	row, ok := tt.Find("Previous session")
	if !ok {
		t.Fatal("row not found")
	}
	if row.H < 30 || row.H > 34 {
		t.Fatalf("palette row height = %.1f, want compact 32", row.H)
	}
	pal := app.Palette.Peek()
	img := tt.Image()
	x := int(row.X + 3)
	y := int(row.Y + row.H/2)
	if x < 0 || y < 0 || x >= img.Bounds().Dx() || y >= img.Bounds().Dy() {
		t.Fatalf("sample point %d,%d out of image %v", x, y, img.Bounds())
	}
	r, g, b, _ := img.At(x, y).RGBA()
	sr, sg, sb := uint8(r>>8), uint8(g>>8), uint8(b>>8)
	expected := pal.Sidebar.Mix(pal.Ink, 0.07)
	closeTo := func(v, want uint8) bool {
		d := int(v) - int(want)
		return d >= -10 && d <= 10
	}
	if !closeTo(sr, expected.R) || !closeTo(sg, expected.G) || !closeTo(sb, expected.B) {
		t.Fatalf("selected row background = #%02x%02x%02x, want hover wash #%02x%02x%02x (accent #%02x%02x%02x)", sr, sg, sb, expected.R, expected.G, expected.B, pal.Accent.R, pal.Accent.G, pal.Accent.B)
	}
	tt.Key(0, ui.KeyEnter)
	tt.Frame()
	if app.PaletteOpen.Peek() {
		t.Fatal("palette stayed open after Enter")
	}
	if app.Selected.Peek() != "t1" {
		t.Fatalf("selected = %q, want t1", app.Selected.Peek())
	}
}

func TestPaletteMovesAndRunsDeepChoice(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	for i := 0; i < 20; i++ {
		id := "cmd-" + string(rune('a'+i))
		reg.AddCommand(feature.Command{
			ID: id, Title: func() string { return "Command " + id },
			Run: func(app *state.App) { app.Selected.Set(id) },
		})
	}
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.PaletteOpen.Set(true)
	tt.Frame()
	for i := 0; i < 10; i++ {
		tt.Key(0, ui.KeyDown)
		tt.Frame()
	}
	tt.Key(0, ui.KeyEnter)
	tt.Frame()
	if app.PaletteOpen.Peek() {
		t.Fatal("palette stayed open")
	}
	if got := app.Selected.Peek(); got != "cmd-j" {
		t.Fatalf("selected = %q, want cmd-j", got)
	}
}

func TestPaletteFiltersAndClearsOnReopen(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddCommand(feature.Command{ID: "alpha", Title: func() string { return "Alpha thing" }, Run: func(app *state.App) {}})
	reg.AddCommand(feature.Command{ID: "beta", Title: func() string { return "Beta thing" }, Run: func(app *state.App) {}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.PaletteOpen.Set(true)
	tt.Frame()
	tt.Type("beta")
	tt.Frame()
	if !tt.HasText("Beta thing") {
		t.Fatalf("filtered command missing: %q", tt.Texts())
	}
	if tt.HasText("Alpha thing") {
		t.Fatalf("non-matching command still shown: %q", tt.Texts())
	}
	tt.Type("zzz")
	tt.Frame()
	if !tt.HasText("没有匹配的操作。请换个名称或清空筛选。") {
		t.Fatalf("empty palette text missing: %q", tt.Texts())
	}
	app.PaletteOpen.Set(false)
	tt.Frame()
	app.PaletteOpen.Set(true)
	tt.Frame()
	if !tt.HasText("Alpha thing") || !tt.HasText("Beta thing") {
		t.Fatalf("query not cleared on reopen: %q", tt.Texts())
	}
}

func TestSessionHeaderStackLayout(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	page := state.Task{ID: "p", Label: "Page the audit log", Title: "Page the audit log", Branch: "page-branch", Repo: "/work/api", CreatedAt: "2026-01-01T00:00:00Z"}
	move := state.Task{ID: "m", Label: "Move the write path", Title: "Move the write path", Branch: "move-branch", BaseRef: "page-branch", Repo: "/work/api", ParentTaskID: "p", CreatedAt: "2026-01-02T00:00:00Z"}
	check := state.Task{ID: "c", Label: "Check the indexes", Title: "Check the indexes", Branch: "check-branch", BaseRef: "page-branch", Repo: "/work/api", ParentTaskID: "m", CreatedAt: "2026-01-03T00:00:00Z"}
	app.Payload.Set(state.Payload{Tasks: []state.Task{page, move, check}})
	app.Selected.Set("p")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPanel(feature.Panel{ID: "files", Title: func() string { return "Files" }, View: func(app *state.App, r *feature.Registry) {}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	root, ok := tt.Find("Page the audit log")
	if !ok {
		t.Fatalf("current pill missing: %q", tt.Texts())
	}
	firstKid, ok := tt.Find("Move the write path")
	if !ok {
		t.Fatalf("first child pill missing: %q", tt.Texts())
	}
	secondKid, ok := tt.Find("Check the indexes")
	if !ok {
		t.Fatalf("second child pill missing: %q", tt.Texts())
	}
	if !(firstKid.X > root.X && secondKid.X > firstKid.X) {
		t.Fatalf("stack order wrong: root=%+v move=%+v check=%+v", root, firstKid, secondKid)
	}
	if !tt.HasText("{") || !tt.HasText("}") || !tt.HasText("|") {
		t.Fatalf("stack separators missing: %q", tt.Texts())
	}
}

func TestHistoryBackAndForward(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}, {ID: "t2", Label: "Two"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "settings", Title: func() string { return "Settings" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-settings")
	}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.Select("t2")
	tt.Frame()
	app.Page.Set("settings")
	tt.Frame()
	if err := tt.Click("后退"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Selected.Peek() != "t2" || app.Page.Peek() != "" {
		t.Fatalf("back = selected %q page %q", app.Selected.Peek(), app.Page.Peek())
	}
	if err := tt.Click("后退"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Selected.Peek() != "t1" {
		t.Fatalf("second back = selected %q", app.Selected.Peek())
	}
	if err := tt.Click("前进"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if app.Selected.Peek() != "t2" {
		t.Fatalf("forward = selected %q", app.Selected.Peek())
	}
}

func TestBotSessionHidesStackHeader(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	bot := state.Task{ID: "b", Label: "Scout", Title: "Scout", Connector: "bot", Repo: "/work/bots/scout"}
	app.Payload.Set(state.Payload{Tasks: []state.Task{bot}})
	app.Selected.Set("b")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPanel(feature.Panel{ID: "files", Title: func() string { return "Files" }, View: func(app *state.App, r *feature.Registry) {}})
	reg.AddPanel(feature.Panel{ID: "changes", Title: func() string { return "Changes" }, View: func(app *state.App, r *feature.Registry) {}})
	reg.AddPanel(feature.Panel{ID: "browser", Title: func() string { return "Browser" }, View: func(app *state.App, r *feature.Registry) {}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	if tt.HasText("Scout") {
		t.Fatalf("bot header title shown: %q", tt.Texts())
	}
	if _, ok := tt.Find("对话"); ok {
		t.Fatal("chat button shown for a bot session")
	}
	if _, ok := tt.Find("Changes"); ok {
		t.Fatal("diff button shown for a bot session")
	}
	if _, ok := tt.Find("Files"); !ok {
		t.Fatalf("files button missing for a bot session: %q", tt.Texts())
	}
	if _, ok := tt.Find("Browser"); !ok {
		t.Fatalf("browser button missing for a bot session: %q", tt.Texts())
	}
	if _, ok := tt.Find("新对话"); !ok {
		t.Fatalf("new conversation button missing for a bot session: %q", tt.Texts())
	}
	if _, ok := tt.Find("拉入群聊"); !ok {
		t.Fatalf("add to group button missing for a bot session: %q", tt.Texts())
	}
}

func TestHelpOverlayFilterAndClose(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) {
		ui.Box().Focusable().Key("test-focus").Label("focus-me").Focus()
	})
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddCommand(feature.Command{
		ID:       "test.help",
		Title:    func() string { return "Help command" },
		Bindings: []string{"help.open"},
		Run:      func(app *state.App) { app.HelpOpen.Set(true) },
	})
	reg.AddCommand(feature.Command{
		ID:       "test.settings",
		Title:    func() string { return "Settings command" },
		Bindings: []string{"settings.open"},
		Run:      func(app *state.App) {},
	})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	if err := tt.Focus("focus-me"); err != nil {
		t.Fatal(err)
	}
	tt.Key(0, ui.KeyF1)
	tt.Frame()
	if !tt.HasText("Rove — 快捷键") {
		t.Fatalf("help did not open on F1: %q", tt.Texts())
	}
	if err := tt.Focus("Rove — 快捷键"); err != nil {
		t.Fatal(err)
	}
	tt.Key(0, ui.KeySlash)
	tt.Frame()
	if !tt.HasText("↑↓ ⇞⇟ 滚动") {
		t.Fatalf("help header missing: %q", tt.Texts())
	}
	tt.Type("zzzz")
	tt.Frame()
	if !tt.HasText("没有匹配的操作。请换个名称或清空筛选。") {
		t.Fatalf("filtered help did not show empty state: %q", tt.Texts())
	}
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if app.HelpOpen.Peek() {
		t.Fatal("escape did not close help")
	}
}

func TestFooterKeyHintsToggle(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	if !tt.HasText("⌘ K") {
		t.Fatalf("footer hints missing by default: %q", tt.Texts())
	}
	prefs := app.Prefs.Peek()
	prefs.KeyHints = false
	app.Prefs.Set(prefs)
	tt.Frame()
	if tt.HasText("⌘ K") {
		t.Fatalf("footer hints stayed with keyHints off: %q", tt.Texts())
	}
}

func TestPaletteSearchesByChord(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddCommand(feature.Command{
		ID:       "test.help",
		Title:    func() string { return "Show keybindings help" },
		Bindings: []string{"help.open"},
		Run:      func(app *state.App) { app.HelpOpen.Set(true) },
	})
	reg.AddCommand(feature.Command{
		ID:       "test.split",
		Title:    func() string { return "Split right" },
		Bindings: []string{"workspace.split.right"},
		Run:      func(app *state.App) {},
	})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.PaletteOpen.Set(true)
	tt.Frame()
	if err := tt.Focus("命令"); err != nil {
		t.Fatal(err)
	}
	tt.Type("f1")
	tt.Frame()
	if !tt.HasText("Show keybindings help") {
		t.Fatalf("chord search missed help: %q", tt.Texts())
	}
	if tt.HasText("Split right") {
		t.Fatalf("chord search kept unrelated command: %q", tt.Texts())
	}
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if app.PaletteOpen.Peek() {
		t.Fatal("escape did not close palette")
	}
}

func TestGlobalShortcutWorksWithoutFocusAcrossPages(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "settings", Title: func() string { return "Settings" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-settings")
	}})
	reg.AddCommand(feature.Command{
		ID:       "test.help",
		Title:    func() string { return "Help command" },
		Bindings: []string{"help.open"},
		Run:      func(app *state.App) { app.HelpOpen.Set(true) },
	})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.Page.Set("settings")
	tt.Frame()
	tt.Key(0, ui.KeyF1)
	tt.Frame()
	if !app.HelpOpen.Peek() {
		t.Fatal("F1 did not open help with no focused pane")
	}
	app.HelpOpen.Set(false)
	tt.Frame()
	app.Page.Set("") // workspace default
	tt.Frame()
	tt.Key(0, ui.KeyF1)
	tt.Frame()
	if !app.HelpOpen.Peek() {
		t.Fatal("F1 did not open help on default page")
	}
}

func TestClosePageFallbackAndPaletteCommand(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "routines", Title: func() string { return "Routines" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-routines")
	}})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	app.Page.Set("routines")
	tt.Frame()
	if err := tt.Focus("page-routines"); err == nil {
		// not focusable; just ensure a focused element exists by focusing the sidebar
	}
	tt.Key(0, ui.KeyQ)
	tt.Frame()
	if app.Page.Peek() != "" {
		t.Fatalf("q did not close the page: %q", app.Page.Peek())
	}
}

func TestPrefixGuideAndBadgesFollowKeymap(t *testing.T) {
	i18n.Set("zh")
	tempLayout(t)
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Label: "One"}})
	app.Selected.Set("t1")
	reg := &feature.Registry{}
	reg.AddSidebar("test", func(app *state.App, r *feature.Registry) {
		ui.Box().Focusable().Key("test-focus").Label("focus-me").Focus()
	})
	reg.AddPage(feature.Page{ID: "chat", Title: func() string { return "Chat" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-default")
	}})
	reg.AddPage(feature.Page{ID: "new-session", Title: func() string { return "New" }, View: func(app *state.App, r *feature.Registry) {
		ui.Text("page-new")
	}})
	reg.AddCommand(feature.Command{
		ID:       "test.new",
		Title:    func() string { return "New session" },
		Bindings: []string{"task.new.global"},
		Run:      func(app *state.App) { app.Page.Set("new-session") },
	})
	reg.AddCommand(feature.Command{
		ID:       "test.settings",
		Title:    func() string { return "Settings" },
		Bindings: []string{"settings.open"},
		Run:      func(app *state.App) {},
	})
	tt := ui.NewTester(View(app, reg), 1200, 800)
	if err := tt.Focus("focus-me"); err != nil {
		t.Fatal(err)
	}
	if !tt.Focused("focus-me") {
		t.Fatal("focus-me not focused")
	}
	tt.Key(ui.Ctrl, ui.KeyA)
	tt.Frame()
	if !keys.For(app).Armed() {
		t.Fatal("prefix not armed")
	}
	if !tt.HasText("⌃ A + N") {
		t.Fatalf("prefix badge missing on nav row: %q", tt.Texts())
	}
	tt.Advance(220 * time.Millisecond)
	tt.Frame()
	if !tt.HasText("⌃ A — 更多 Rove 命令") {
		t.Fatalf("prefix guide missing: %q", tt.Texts())
	}
	if !tt.HasText("⌃ A + ,") {
		t.Fatalf("prefix guide row missing: %q", tt.Texts())
	}
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if tt.HasText("⌃ A — 更多 Rove 命令") {
		t.Fatalf("prefix guide stayed after escape: %q", tt.Texts())
	}
	store := keys.For(app)
	store.HoldDown()
	tt.Advance(420 * time.Millisecond)
	tt.Frame()
	if !tt.HasText("按住 ⌘ — Rove 快捷键") {
		t.Fatalf("held guide missing: %q", tt.Texts())
	}
	store.ReleaseHold()
	tt.Frame()
	if tt.HasText("按住 ⌘ — Rove 快捷键") {
		t.Fatalf("held guide stayed after release: %q", tt.Texts())
	}
}
