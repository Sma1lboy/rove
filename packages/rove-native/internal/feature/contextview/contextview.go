// Package contextview is rove-web's context panel: what fills the selected
// session's context window, and the header button that opens it.
package contextview

import (
	"math"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

// Hooks reads the workspace's tabs. EngineTab is a tracked read: the selected
// tab if it runs an engine, else the task's first engine tab; known is false
// until the tabs have loaded.
type Hooks struct {
	EngineTab func(app *state.App, r *feature.Registry, taskID string) (tabID string, known bool)
}

func Register(r *feature.Registry, hooks Hooks) {
	r.AddPanel(feature.Panel{
		ID:    "context",
		Title: func() string { return i18n.T("context.title") },
		Icon:  "gauge",
		View: func(app *state.App, r *feature.Registry) {
			view(app, r, hooks)
		},
		Meter: func(app *state.App, r *feature.Registry) func() (float64, string, bool) {
			return buttonMeter(app, r, hooks)
		},
	})
}

type buttonKey struct {
	task, tab, cue string
	hello          any
	open           bool
}

// buttonMeter is the header button's reading. It asks without probing and only
// when the session, tab, tab status or connection changes: probing and polling
// belong to the open panel.
func buttonMeter(app *state.App, r *feature.Registry, hooks Hooks) func() (float64, string, bool) {
	st := storeFor(app)
	ui.Watch(func() buttonKey {
		conn := app.Conn.Get()
		key := buttonKey{task: app.Selected.Get(), hello: conn.Hello, open: conn.Status == state.Open}
		if key.task == "" {
			return key
		}
		key.tab, _ = hooks.EngineTab(app, r, key.task)
		for _, task := range app.Payload.Get().Tasks {
			if task.ID == key.task {
				key.cue = task.TabStatus[key.tab].Kind
				break
			}
		}
		return key
	}, func(key, _ buttonKey) {
		if key.open && key.tab != "" {
			st.glance(key)
		}
	})
	return func() (float64, string, bool) {
		task := app.Selected.Get()
		if task == "" {
			return 0, "", false
		}
		tab, _ := hooks.EngineTab(app, r, task)
		st.keptRev.Get()
		m := st.keptMeter(task + "/" + tab)
		if m == nil || m.Percent == nil {
			return 0, "", false
		}
		percent := *m.Percent
		label := strings.ReplaceAll(i18n.T("context.ring"), "{percent}", strconv.Itoa(int(math.Round(percent))))
		return percent, label, true
	}
}
