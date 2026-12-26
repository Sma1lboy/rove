package widgets

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var models = map[*state.App]*model{} // UI thread only

func tr(key string) string { return i18n.T(key) }

func fill(msg, name, value string) string {
	return strings.ReplaceAll(msg, "{"+name+"}", value)
}

func modelFor(app *state.App) *model {
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

// Register adds the desktop's widget preview. rove-web has no sidebar entry for
// it (it is opened from a mod's menu), so the page is listed only while open.
func Register(r *feature.Registry) {
	title := func() string { return i18n.Peek("widgets.dialog") }
	r.AddPage(feature.Page{
		ID:      "widgets",
		Title:   title,
		Icon:    "apps",
		View:    func(app *state.App, _ *feature.Registry) { pageView(app, modelFor(app)) },
		Visible: func(app *state.App) bool { return app.Page.Get() == "widgets" },
	})
	r.AddCommand(feature.Command{
		ID:       "widgets.open",
		Title:    title,
		Keywords: "widgets widget iphone 小组件",
		Run:      func(app *state.App) { app.Page.Set("widgets") },
	})
}

type model struct {
	app        *state.App
	ctx        *ui.Context
	rows       []widgetRow
	loaded     bool
	failed     bool
	err        string
	subscribed bool
	busy       map[string]bool
	picked     map[string]*ui.Signal[int]
	rev        *ui.Signal[int]
	stopTick   func()
}

func (m *model) bump() { m.rev.Update(func(v int) int { return v + 1 }) }

func newModel(app *state.App) *model {
	m := &model{app: app, busy: map[string]bool{}, picked: map[string]*ui.Signal[int]{}, rev: ui.NewSignal(0)}
	app.Client.On("widgets", func(raw json.RawMessage) {
		var p payload
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		app.Post(func() { m.apply(p.Widgets) })
	})
	app.Client.OnOpen(func() {
		app.Post(func() {
			if m.subscribed {
				m.subscribe()
			}
		})
	})
	return m
}

func (m *model) apply(rows []widgetRow) {
	m.rows, m.loaded, m.failed, m.err = rows, true, false, ""
	m.bump()
}

// open runs as the page appears; close as it goes.
func (m *model) open() {
	if m.subscribed {
		return
	}
	m.subscribed = true
	m.subscribe()
	m.tick()
}

func (m *model) close() {
	if !m.subscribed {
		return
	}
	m.subscribed = false
	if m.stopTick != nil {
		m.stopTick()
		m.stopTick = nil
	}
	go func() { _ = callWidgets(m.app, "widgets.unsubscribe", nil, nil) }()
}

// tick repaints once a minute while open, for relative dates and "Out of date".
func (m *model) tick() {
	if m.ctx == nil {
		return
	}
	m.stopTick = m.ctx.After(time.Minute, func() {
		m.bump()
		m.tick()
	})
}

func (m *model) subscribe() {
	go func() {
		var p payload
		err := callWidgets(m.app, "widgets.subscribe", map[string]any{"app": false, "preview": true}, &p)
		m.app.Post(func() {
			switch {
			case err == nil:
				m.apply(p.Widgets)
			case m.app.Conn.Peek().Status == state.Open:
				m.failed, m.err = true, editorui.ErrorDetail(err)
				m.bump()
			}
		})
	}()
}

func (m *model) retry() {
	m.failed = false
	m.bump()
	m.subscribe()
}

func (m *model) refresh(widget string) {
	if m.busy[widget] {
		return
	}
	m.busy[widget] = true
	m.bump()
	go func() {
		err := callWidgets(m.app, "widgets.refresh", map[string]any{"widget": widget}, nil)
		m.app.Post(func() {
			delete(m.busy, widget)
			if err != nil && m.ctx != nil {
				msg := editorui.ErrorDetail(err)
				m.ctx.AddToast(ui.Toast{ID: "widgets-" + widget, Type: "error", Title: msg})
			}
			m.bump()
		})
	}()
}
