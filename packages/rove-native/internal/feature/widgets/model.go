package widgets

import (
	"encoding/json"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var (
	modelsMu  sync.Mutex
	models    = map[*state.App]*Model{}
	lastModel *Model
)

func tr(key string) string     { return i18n.T(key) }
func trPeek(key string) string { return i18n.Peek(key) }

func fill(msg, name, value string) string {
	return i18nFill(msg, name, value)
}

func i18nFill(msg, name, value string) string {
	out := []rune{}
	rs := []rune(msg)
	for i := 0; i < len(rs); i++ {
		if rs[i] == '{' {
			j := i + 1
			for j < len(rs) && rs[j] != '}' {
				j++
			}
			if j < len(rs) && string(rs[i+1:j]) == name {
				out = append(out, []rune(value)...)
				i = j
				continue
			}
		}
		out = append(out, rs[i])
	}
	return string(out)
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	lastModel = m
	return m
}

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "widgets",
		Title: func() string { return i18n.T("widgets.pageTitle") },
		Icon:  "apps",
		View:  func(app *state.App, _ *feature.Registry) { pageView(app, modelFor(app)) },
	})
	r.AddSidebar("widgets", func(app *state.App, _ *feature.Registry) {
		sidebarRow(app, modelFor(app))
	})
	r.AddCommand(feature.Command{
		ID:       "widgets.open",
		Title:    func() string { return i18n.T("widgets.pageTitle") },
		Keywords: "widgets iphone 小组件",
		Run:      func(app *state.App) { app.Page.Set("widgets") },
	})
}

type Model struct {
	app        *state.App
	ctx        *ui.Context
	rows       *ui.Signal[[]WidgetRow]
	loaded     bool
	loading    bool
	failed     bool
	err        string
	subscribed bool
	busy       map[string]bool
	rev        *ui.Signal[int]
	sizes      map[string]*ui.Signal[string]
}

func (m *Model) bump() { m.rev.Update(func(v int) int { return v + 1 }) }

func newModel(app *state.App) *Model {
	m := &Model{
		app: app, rows: ui.NewSignalFunc([]WidgetRow(nil), nil), busy: map[string]bool{},
		rev: ui.NewSignal(0), sizes: map[string]*ui.Signal[string]{},
	}
	app.Client.On("widgets", func(raw json.RawMessage) {
		var payload struct {
			Widgets []WidgetRow `json:"widgets"`
		}
		if json.Unmarshal(raw, &payload) != nil {
			return
		}
		app.Post(func() {
			m.apply(payload.Widgets)
		})
	})
	return m
}

func (m *Model) apply(rows []WidgetRow) {
	m.loaded = true
	m.loading = false
	m.failed = false
	m.err = ""
	m.rows.Set(rows)
	m.bump()
}

func (m *Model) subscribe() {
	if m.subscribed {
		return
	}
	m.subscribed = true
	if !m.loaded && !m.loading {
		m.loading = true
	}
	m.bump()
	go func() {
		var payload struct {
			Widgets []WidgetRow `json:"widgets"`
		}
		err := callWidgets(m.app, "widgets.subscribe", map[string]any{"app": false, "preview": true}, &payload)
		m.app.Post(func() {
			if err != nil {
				m.failed = true
				m.loading = false
				m.err = widgetErrorText(err)
				m.bump()
				return
			}
			m.apply(payload.Widgets)
		})
	}()
}

func (m *Model) unsubscribe() {
	if !m.subscribed {
		return
	}
	m.subscribed = false
	go func() { _ = callWidgets(m.app, "widgets.unsubscribe", nil, nil) }()
}

func (m *Model) retry() {
	m.failed = false
	m.loading = true
	m.subscribed = false
	m.bump()
	m.subscribe()
}

func (m *Model) refresh(widget string) {
	if m.busy[widget] {
		return
	}
	m.busy[widget] = true
	m.bump()
	go func() {
		err := callWidgets(m.app, "widgets.refresh", map[string]any{"widget": widget}, nil)
		m.app.Post(func() {
			delete(m.busy, widget)
			if err != nil {
				m.err = widgetErrorText(err)
			}
			m.bump()
		})
	}()
}

func (m *Model) sizeFor(row WidgetRow) *ui.Signal[string] {
	key := row.Widget
	sig := m.sizes[key]
	if sig == nil {
		sig = ui.NewSignal("")
		m.sizes[key] = sig
	}
	return sig
}
