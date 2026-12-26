package keys

import (
	"encoding/json"
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func testApp(t *testing.T) *state.App {
	t.Helper()
	t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	return app
}

func regWith(cmds ...feature.Command) *feature.Registry {
	r := &feature.Registry{}
	for _, cmd := range cmds {
		if cmd.Title == nil {
			id := cmd.ID
			cmd.Title = func() string { return id }
		}
		r.AddCommand(cmd)
	}
	return r
}

func countCmd(counter *int, bindings ...string) feature.Command {
	return feature.Command{
		ID:       "test." + bindings[0],
		Bindings: bindings,
		Run:      func(app *state.App) { *counter++ },
	}
}

func TestDesktopDefaultsAndFormatting(t *testing.T) {
	app := testApp(t)
	store := Init(app)
	if got := store.ShortcutText("palette.open"); got != "⌘ K" {
		t.Fatalf("palette shortcut = %q", got)
	}
	if got := store.ShortcutText("help.open"); got != "⌘ /" {
		t.Fatalf("help shortcut = %q", got)
	}
	if got := store.ShortcutText("settings.open"); got != "⌘ ," {
		t.Fatalf("settings shortcut = %q", got)
	}
	row, ok := store.Row("focus.sidebar")
	if !ok {
		t.Fatal("focus.sidebar missing")
	}
	for _, chord := range row.Keys {
		if chord == "ctrl+q" || chord == "cmd+q" {
			t.Fatalf("ctrl+q must be dropped on mac desktop: %v", row.Keys)
		}
	}
	split, _ := store.Row("workspace.split.down")
	if len(split.Keys) != 1 || split.Keys[0] != "cmd+shift+d" {
		t.Fatalf("split down keys = %v", split.Keys)
	}
	splitRight, _ := store.Row("workspace.split.right")
	if len(splitRight.Keys) != 2 || splitRight.Keys[0] != "cmd+d" || splitRight.Keys[1] != `cmd+\` {
		t.Fatalf("split right keys = %v", splitRight.Keys)
	}
	if NormalizeChord("Shift+P") != "shift+p" || NormalizeChord("ctrl+shift+p") != "ctrl+shift+p" {
		t.Fatal("normalize chord failed")
	}
	if FormatChord("ctrl+shift+p") != "⌃⇧ P" {
		t.Fatalf("format = %q", FormatChord("ctrl+shift+p"))
	}
}

func TestResolveSnapshotOverridesAndPrefix(t *testing.T) {
	prefix := []string{","}
	data := wireData{
		Rows: []wireRow{
			{ID: "palette.open", Keys: []string{"ctrl+shift+k"}},
			{ID: "settings.open", PrefixKeys: &prefix},
			{ID: "unknown.id", Keys: []string{"x"}},
		},
		Prefix: wirePrefix{FirstStrokes: []string{"ctrl+b"}, TimeoutMs: 2500},
		Mods:   []ModChord{{Chord: "ctrl+g", Kind: "pane", Target: "examples.lazygit.git"}, {Chord: "f6", Kind: "action", Target: "examples.notify.test"}},
	}
	snap := resolveSnapshot(data, 7)
	if snap.Rev != 7 {
		t.Fatalf("rev = %d", snap.Rev)
	}
	pal := snap.ByID["palette.open"]
	if len(pal.Keys) != 1 || pal.Keys[0] != "cmd+shift+k" {
		t.Fatalf("override keys = %v", pal.Keys)
	}
	if len(snap.ByID["settings.open"].PrefixKeys) != 1 || snap.ByID["settings.open"].PrefixKeys[0] != "," {
		t.Fatalf("prefix override = %v", snap.ByID["settings.open"].PrefixKeys)
	}
	if len(snap.Prefix.FirstStrokes) != 1 || snap.Prefix.FirstStrokes[0] != "ctrl+b" || snap.Prefix.TimeoutMs != 2500 {
		t.Fatalf("prefix config = %+v", snap.Prefix)
	}
	if len(snap.Mods) != 2 || snap.Mods[0].Kind != "pane" || snap.Mods[1].Target != "examples.notify.test" {
		t.Fatalf("mods = %+v", snap.Mods)
	}
	disabled := resolveSnapshot(wireData{Prefix: wirePrefix{Key: json.RawMessage("null")}}, 8)
	if len(disabled.Prefix.FirstStrokes) != 0 {
		t.Fatalf("prefix should be disabled: %v", disabled.Prefix.FirstStrokes)
	}
}

func TestDispatchDirectPrefixAndScopes(t *testing.T) {
	app := testApp(t)
	store := Init(app)
	helpCount, sidebarCount, settingsCount := 0, 0, 0
	reg := regWith(
		countCmd(&helpCount, "help.open"),
		countCmd(&sidebarCount, "sidebar.select"),
		countCmd(&settingsCount, "settings.open"),
	)
	tt := ui.NewTester(func() {
		Init(app)
		root := ui.Column().Children(func() {
			ui.Box().Focusable().Key("focus-me").Label("focus-me").Focus()
		})
		root.OnKey(func(ev ui.KeyEvent) bool {
			if ev.Key == ui.KeyUnknown {
				HandleModifierKey(app, ev)
				return true
			}
			return HandleKey(app, reg, store.Surface(), ev)
		})
	}, 640, 400)
	if err := tt.Focus("focus-me"); err != nil {
		t.Fatal(err)
	}
	store.SetSurface(SurfaceWorkspace)
	tt.Key(0, ui.KeyF1)
	if helpCount != 1 {
		t.Fatalf("F1 did not run help.open: %d", helpCount)
	}
	tt.Key(0, ui.KeyEnter)
	if sidebarCount != 0 {
		t.Fatalf("sidebar-scoped command fired in workspace: %d", sidebarCount)
	}
	store.SetSurface(SurfaceSidebar)
	tt.Key(0, ui.KeyEnter)
	if sidebarCount != 1 {
		t.Fatalf("sidebar-scoped command did not fire: %d", sidebarCount)
	}
	store.SetSurface(SurfaceWorkspace)
	tt.Key(ui.Ctrl, ui.KeyA)
	if !store.Armed() {
		t.Fatal("prefix did not arm")
	}
	tt.Key(0, ui.KeyComma)
	if settingsCount != 1 {
		t.Fatalf("prefix command did not run: %d", settingsCount)
	}
	if store.Armed() {
		t.Fatal("prefix stayed armed after dispatch")
	}
	tt.Key(ui.Ctrl, ui.KeyA)
	tt.Key(0, ui.KeyEscape)
	if store.Armed() {
		t.Fatal("escape did not disarm prefix")
	}
}

func TestTerminalDispatchOwnsReservedKeys(t *testing.T) {
	app := testApp(t)
	store := Init(app)
	paletteCount, splitCount := 0, 0
	reg := regWith(
		feature.Command{ID: "test.palette", Bindings: []string{"palette.open"}, Run: func(app *state.App) {
			paletteCount++
			app.PaletteOpen.Set(true)
		}},
		feature.Command{ID: "test.split", Bindings: []string{"workspace.split.right"}, Run: func(app *state.App) { splitCount++ }},
	)
	keys := For(app)
	keys.SetSurface(SurfaceTerminal)
	if !HandleTerminalKey(app, reg, ui.Super, ui.KeyK) {
		t.Fatal("cmd+k not handled in terminal")
	}
	if paletteCount != 1 {
		t.Fatalf("palette count = %d", paletteCount)
	}
	app.PaletteOpen.Set(false)
	if !HandleTerminalKey(app, reg, ui.Super, ui.KeyD) {
		t.Fatal("cmd+d not handled in terminal")
	}
	if splitCount != 1 {
		t.Fatalf("split count = %d", splitCount)
	}
	if !HandleTerminalKey(app, reg, ui.Ctrl, ui.KeyA) || !store.Armed() {
		t.Fatal("ctrl+a prefix did not arm in terminal")
	}
	store.Disarm()
	if HandleTerminalKey(app, reg, 0, ui.KeyA) {
		t.Fatal("unbound key was swallowed in terminal")
	}
}

func TestTextInputOwnershipAndIMEComposition(t *testing.T) {
	app := testApp(t)
	store := Init(app)
	text := ui.NewSignal("")
	typeCount, paletteCount := 0, 0
	reg := regWith(
		feature.Command{ID: "test.type", Bindings: []string{"app.quit"}, Run: func(app *state.App) { typeCount++ }},
		feature.Command{ID: "test.palette", Bindings: []string{"palette.open"}, Run: func(app *state.App) { paletteCount++ }},
	)
	tt := ui.NewTester(func() {
		Init(app)
		root := ui.Column().Children(func() {
			field := ui.TextInput(text)
			field.Key("field").Label("Field")
			field.Focus()
		})
		root.ObserveInput(func(ev ui.InputEvent) {
			switch ev.Kind {
			case ui.InputCompose:
				store.SetComposing(ev.Text != "")
			case ui.InputText, ui.InputCommand:
				store.SetComposing(false)
			}
		})
		root.OnKey(func(ev ui.KeyEvent) bool {
			return HandleKey(app, reg, SurfaceSidebar, ev)
		})
	}, 640, 400)
	if err := tt.Focus("Field"); err != nil {
		t.Fatal(err)
	}
	store.SetSurface(SurfaceSidebar)
	tt.Key(0, ui.KeyQ)
	if typeCount != 0 {
		t.Fatalf("bare letter triggered command while typing: %d", typeCount)
	}
	tt.Type("q")
	tt.Frame()
	if text.Peek() != "q" {
		t.Fatalf("typed text = %q", text.Peek())
	}
	tt.Key(ui.Ctrl, ui.KeyA)
	if store.Armed() {
		t.Fatal("prefix armed while typing in a field")
	}
	tt.Key(ui.Super, ui.KeyK)
	if paletteCount != 1 {
		t.Fatalf("cmd+k did not work from a field: %d", paletteCount)
	}
	tt.Compose("ni", 2)
	if !store.Composing() {
		t.Fatal("composing state not tracked")
	}
	tt.Key(ui.Super, ui.KeyK)
	if paletteCount != 1 {
		t.Fatalf("shortcut fired during IME composition: %d", paletteCount)
	}
	tt.Type("你")
	tt.Frame()
	if store.Composing() {
		t.Fatal("composition did not clear after commit")
	}
	if text.Peek() == "q" || text.Peek() == "" {
		t.Fatalf("text after IME = %q", text.Peek())
	}
	tt.Key(ui.Super, ui.KeyK)
	if paletteCount != 2 {
		t.Fatalf("shortcut did not return after IME: %d", paletteCount)
	}
}

func TestFocusPaneClampsAcrossSurfaces(t *testing.T) {
	app := testApp(t)
	store := Init(app)
	reg := &feature.Registry{}
	reg.AddPanel(feature.Panel{ID: "files", Title: func() string { return "Files" }, View: func(app *state.App, r *feature.Registry) {}})
	app.RightPanel.Set("files")
	var visits []Surface
	SetFocusTarget(app, SurfaceSidebar, func() { visits = append(visits, SurfaceSidebar) })
	SetFocusTarget(app, SurfaceWorkspace, func() { visits = append(visits, SurfaceWorkspace) })
	SetFocusTarget(app, SurfaceFiles, func() { visits = append(visits, SurfaceFiles) })
	store.SetSurface(SurfaceWorkspace)
	FocusPane(app, reg, FocusPrev)
	if len(visits) != 1 || visits[0] != SurfaceSidebar || store.Surface() != SurfaceSidebar {
		t.Fatalf("prev from workspace = %v surface %q", visits, store.Surface())
	}
	FocusPane(app, reg, FocusPrev)
	if len(visits) != 2 || visits[1] != SurfaceSidebar {
		t.Fatalf("prev should clamp at sidebar: %v", visits)
	}
	FocusPane(app, reg, FocusNext)
	if len(visits) != 3 || visits[2] != SurfaceWorkspace || store.Surface() != SurfaceWorkspace {
		t.Fatalf("next from sidebar = %v surface %q", visits, store.Surface())
	}
	FocusPane(app, reg, FocusNext)
	if len(visits) != 4 || visits[3] != SurfaceFiles || store.Surface() != SurfaceFiles {
		t.Fatalf("next from workspace = %v surface %q", visits, store.Surface())
	}
	FocusPane(app, reg, FocusNext)
	if len(visits) != 5 || visits[4] != SurfaceFiles {
		t.Fatalf("next should clamp at files: %v", visits)
	}
}
