package desktop

import (
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

const (
	zoomMin, zoomMax = -6, 8
	zoomFile         = "zoom-level.txt"
)

var (
	zoomLevel    *ui.Signal[int]
	frameContext *ui.Context
)

func Frame(app *state.App, view func()) func() {
	zoomLevel = ui.NewSignal(loadZoom())
	return func() {
		view()
		computersDialog(app)
		c := ui.Current()
		frameContext = c
		ui.Watch(func() int { return zoomLevel.Get() }, func(level, _ int) {
			c.SetZoom(float32(math.Pow(1.2, float64(level)*0.5)))
		})
		ui.Watch(func() string { return windowTitle(app) }, func(title, _ string) {
			if w := menuHost.Window; w != nil && w() != nil {
				w().SetTitle(title)
			}
		})
		ui.Watch(i18n.Current, func(_, _ string) { buildMenu() })
		if store := keys.For(app); store != nil {
			ui.Watch(store.SnapSignal().Get, func(_, _ *keys.Snapshot) { buildMenu() })
		}
	}
}

func windowTitle(app *state.App) string {
	title := "rove"
	id := app.Selected.Get()
	for _, task := range app.Tasks.Get() {
		if task.ID == id {
			title = task.Label + " - " + title
			break
		}
	}
	if pending := state.PendingCount(app.Payload.Get(), app.Tabs.Get()); pending > 0 {
		title = fmt.Sprintf("(%d) %s", pending, title)
	}
	return title
}

func Zoom(step int) {
	if zoomLevel == nil {
		return
	}
	level := 0
	if step != 0 {
		level = min(zoomMax, max(zoomMin, zoomLevel.Peek()+step))
	}
	zoomLevel.Set(level)
	writeUserFile(zoomFile, strconv.Itoa(level))
}

func loadZoom() int {
	level, err := strconv.Atoi(strings.TrimSpace(readUserFile(zoomFile)))
	if err != nil {
		return 0
	}
	return min(zoomMax, max(zoomMin, level))
}

func stateDirOverride() string { return strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR")) }
