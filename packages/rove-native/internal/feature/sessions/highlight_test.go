package sessions

import (
	"testing"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func closeColor(a, b uint32) bool {
	d := int(a>>8) - int(b>>8)
	return d >= -8 && d <= 8
}

func TestBotRowHighlightsOnlyOnSessionPage(t *testing.T) {
	t.Setenv("ROVE_NATIVE_UI_STATE", t.TempDir()+"/layout.json")
	t.Setenv("ROVE_NATIVE_STATE_DIR", "")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Tasks.Set([]bridge.TaskRow{{ID: "bot1", Label: "Scout", Title: "Scout", Connector: "bot"}})
	app.Selected.Set("bot1")
	tt := ui.NewTester(func() {
		app.Attach(ui.Current())
		ui.Box().Style(s.Width(s.Fill), s.Height(s.Fill), s.Background(app.Palette.Get().Sidebar)).Children(func() {
			View(app, nil)
		})
	}, 320, 300)
	tt.Frame()
	pal := app.Palette.Peek()
	sample := func() (uint32, uint32, uint32) {
		t.Helper()
		rect, ok := tt.Find("Scout")
		if !ok {
			t.Fatalf("bot row missing: %v", tt.Texts())
		}
		img := tt.Image()
		r, g, b, _ := img.At(int(rect.X+1), int(rect.Y+rect.H/2)).RGBA()
		return r, g, b
	}
	r, g, b := sample()
	if !closeColor(r, uint32(pal.Menu.R)<<8) || !closeColor(g, uint32(pal.Menu.G)<<8) || !closeColor(b, uint32(pal.Menu.B)<<8) {
		t.Fatalf("selected bot row = %02x%02x%02x, want menu %02x%02x%02x", r>>8, g>>8, b>>8, pal.Menu.R, pal.Menu.G, pal.Menu.B)
	}
	app.Page.Set("routines")
	tt.Frame()
	r, g, b = sample()
	if !closeColor(r, uint32(pal.Sidebar.R)<<8) || !closeColor(g, uint32(pal.Sidebar.G)<<8) || !closeColor(b, uint32(pal.Sidebar.B)<<8) {
		t.Fatalf("bot row on routines page = %02x%02x%02x, want sidebar %02x%02x%02x", r>>8, g>>8, b>>8, pal.Sidebar.R, pal.Sidebar.G, pal.Sidebar.B)
	}
}
