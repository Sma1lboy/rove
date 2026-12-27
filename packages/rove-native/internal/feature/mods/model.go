package mods

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	shared "rove-native/internal/modshared"
	"rove-native/internal/state"
)

var models = map[*state.App]*Model{}

func modelFor(app *state.App) *Model {
	if m, ok := models[app]; ok {
		return m
	}
	m := &Model{
		app:             app,
		request:         app.Client.Request,
		post:            app.Post,
		loading:         map[string]bool{},
		pending:         map[string]bool{},
		Plugins:         ui.NewSignalFunc(pluginsState{}, nil),
		Builtins:        ui.NewSignalFunc(builtinsState{}, nil),
		Market:          ui.NewSignalFunc(marketState{}, nil),
		Tab:             ui.NewSignal(""),
		Featured:        ui.NewSignal(""),
		BusyAction:      ui.NewSignal(""),
		DialogErr:       ui.NewSignal(""),
		Reading:         ui.NewSignal(""),
		WidgetSize:      ui.NewSignal("medium"),
		Asking:          ui.NewSignal(""),
		InstallSpec:     ui.NewSignal(""),
		InstallOpen:     ui.NewSignal(false),
		RemoveOpen:      ui.NewSignal(false),
		RemoveID:        ui.NewSignal(""),
		RemoveName:      ui.NewSignal(""),
		RemoveLinked:    ui.NewSignal(false),
		InstallFormOpen: ui.NewSignal(false),
		FeaturePick:     ui.NewSignal(-1),
		Cursor:          ui.NewSignal(""),
		MenuOther:       map[string]*ui.Signal[bool]{},
		MenusOpen:       map[string]*ui.Signal[bool]{},
		Widgets:         ui.NewSignalFunc(widgetsState{}, nil),
		WidgetsOpen:     ui.NewSignal(false),
		WidgetsMod:      ui.NewSignal(""),
		Drafts:          map[string]*ui.Signal[string]{},
	}
	models[app] = m
	app.Client.OnOpen(func() {
		if app.Page.Peek() == "mods" {
			m.loadAll()
		}
	})
	app.Client.On("widgets", func(raw json.RawMessage) {
		rows, ok := shared.ParseWidgetsPayload(raw)
		if !ok {
			return
		}
		m.ui(func() {
			m.updateWidgets(func(w *widgetsState) {
				w.Loaded = true
				w.Err = ""
				w.Rows = rows
			})
		})
	})
	return m
}

type pluginsState struct {
	Loaded bool
	Rows   []shared.Row
	Err    string
}

type builtinsState struct {
	Loaded bool
	Rows   []shared.Builtin
	Err    string
}

type marketState struct {
	Loaded  bool
	Offline bool
	Entries []shared.MarketEntry
	Err     string
}

type widgetsState struct {
	Loaded bool
	Rows   []shared.WidgetRow
	Err    string
}

type Model struct {
	app     *state.App
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())

	loading map[string]bool
	pending map[string]bool
	started bool

	Plugins  *ui.Signal[pluginsState]
	Builtins *ui.Signal[builtinsState]
	Market   *ui.Signal[marketState]

	Tab        *ui.Signal[string]
	Featured   *ui.Signal[string]
	BusyAction *ui.Signal[string]
	DialogErr  *ui.Signal[string] // why the open dialog's write failed
	Asking     *ui.Signal[string] // the spec the install dialog is about
	Reading    *ui.Signal[string] // the widget being read again
	WidgetSize *ui.Signal[string]

	ctx             *ui.Context
	InstallSpec     *ui.Signal[string]
	InstallOpen     *ui.Signal[bool]
	RemoveOpen      *ui.Signal[bool]
	RemoveID        *ui.Signal[string]
	RemoveName      *ui.Signal[string]
	RemoveLinked    *ui.Signal[bool]
	InstallFormOpen *ui.Signal[bool]
	FeaturePick     *ui.Signal[int]
	Cursor          *ui.Signal[string]
	MenuOther       map[string]*ui.Signal[bool]
	MenusOpen       map[string]*ui.Signal[bool]
	Widgets         *ui.Signal[widgetsState]
	WidgetsOpen     *ui.Signal[bool]
	WidgetsMod      *ui.Signal[string]

	Drafts map[string]*ui.Signal[string]
	// pressing holds while a pane control is on its way to the mod.
	pressing bool
}

func (m *Model) ui(fn func()) {
	if m.post != nil {
		m.post(fn)
	} else {
		m.app.Post(fn)
	}
}

func (m *Model) activeTab() string {
	if chosen := m.Tab.Peek(); chosen != "" {
		return chosen
	}
	plugins := m.Plugins.Peek()
	if plugins.Loaded && len(plugins.Rows) == 0 {
		return "market"
	}
	return "installed"
}

func (m *Model) busy() bool {
	return m.BusyAction.Peek() != ""
}

func (m *Model) busyName() string {
	return m.BusyAction.Peek()
}

func (m *Model) setTab(tab string) {
	m.FeaturePick.Set(-1)
	m.Tab.Set(tab)
}

func (m *Model) showFeature(id string) {
	m.Featured.Set(id)
	m.FeaturePick.Set(-1)
	m.Tab.Set("market")
}

func (m *Model) openWidgets(modID string) {
	m.WidgetsMod.Set(modID)
	m.WidgetsOpen.Set(true)
	m.updateWidgets(func(w *widgetsState) {
		w.Loaded = false
		w.Err = ""
		w.Rows = nil
	})
	m.loadWidgets()
}

func (m *Model) closeWidgets() {
	if !m.WidgetsOpen.Peek() {
		return
	}
	m.WidgetsOpen.Set(false)
	kit.Go[struct{}](m.app, 10*time.Second, "widgets.unsubscribe", map[string]any{}, nil)
}

func (m *Model) refreshWidget(id string) {
	m.Reading.Set(id)
	kit.Go(m.app, 20*time.Second, "widgets.refresh", map[string]any{"widget": id}, func(_ struct{}, err error) {
		m.Reading.Set("")
		if err != nil {
			kit.ToastError(m.ctx, err)
			return
		}
		m.loadWidgets()
	})
}
