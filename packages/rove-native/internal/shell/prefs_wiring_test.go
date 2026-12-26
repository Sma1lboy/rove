package shell

import (
	"bytes"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestWorkingBorderFollowsRunningAndPreference(t *testing.T) {
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	defer app.Close()
	app.Prefs.Set(state.Prefs{UIFontSize: 14, WorkingBorder: "flow", KeyHints: true})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", RowStatus: &bridge.RowStatus{Kind: "running"}}})
	app.Selected.Set("t1")

	view := func() {
		ui.Box().Style(s.Width(160), s.Height(90), s.Position(s.Relative)).Children(func() {
			workingBorderBox(app, nil)
		})
	}
	empty := ui.NewTester(func() {
		ui.Box().Style(s.Width(160), s.Height(90))
	}, 160, 90)
	empty.Frame()

	tt := ui.NewTester(view, 160, 90)
	tt.Frame()
	first := append([]byte(nil), tt.Image().Pix...)
	if bytes.Equal(first, empty.Image().Pix) {
		t.Fatal("working border did not draw for a running task")
	}
	tt.Advance(200 * time.Millisecond)
	second := tt.Image().Pix
	if bytes.Equal(first, second) {
		t.Fatal("flow working border did not animate")
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1"}})
	idle := ui.NewTester(view, 160, 90)
	idle.Frame()
	if !bytes.Equal(empty.Image().Pix, idle.Image().Pix) {
		t.Fatal("working border drew for an idle task")
	}

	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", RowStatus: &bridge.RowStatus{Kind: "running"}}})
	app.Prefs.Set(state.Prefs{UIFontSize: 14, WorkingBorder: "still", KeyHints: true})
	still := ui.NewTester(view, 160, 90)
	still.Frame()
	stillFirst := append([]byte(nil), still.Image().Pix...)
	if bytes.Equal(stillFirst, empty.Image().Pix) {
		t.Fatal("still working border did not draw")
	}
	still.Advance(200 * time.Millisecond)
	if !bytes.Equal(stillFirst, still.Image().Pix) {
		t.Fatal("still working border animated")
	}

	app.Prefs.Set(state.Prefs{UIFontSize: 14, WorkingBorder: "flow", KeyHints: true})
	motion := ui.NewTesterWith(view, 160, 90, ui.TesterOptions{ReduceMotion: true})
	motion.Frame()
	motionFirst := append([]byte(nil), motion.Image().Pix...)
	motion.Advance(200 * time.Millisecond)
	if !bytes.Equal(motionFirst, motion.Image().Pix) {
		t.Fatal("reduced motion animated the working border")
	}

	reg := &feature.Registry{}
	reg.AddPage(feature.Page{ID: "workspace", Title: func() string { return "Workspace" }, View: func(*state.App, *feature.Registry) {}})
	reg.AddPage(feature.Page{ID: "settings", Title: func() string { return "Settings" }, View: func(*state.App, *feature.Registry) {}})
	app.Page.Set("")
	if !workingBorderActive(app, reg) {
		t.Fatal("working border inactive on chat page with running task")
	}
	app.Page.Set("settings")
	if workingBorderActive(app, reg) {
		t.Fatal("working border active on settings page")
	}
	app.Page.Set("")
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1"}})
	if workingBorderActive(app, reg) {
		t.Fatal("working border active for idle task")
	}
}
