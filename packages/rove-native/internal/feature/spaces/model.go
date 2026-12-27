package spaces

import (
	"encoding/json"
	"reflect"
	"strings"
	"sync"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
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
	return strings.ReplaceAll(msg, "{"+name+"}", value)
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
	r.AddNavRows(func(app *state.App) []feature.NavRow { return navRows(app, modelFor(app)) })
	r.AddPage(feature.Page{
		ID:    "spaces",
		Title: spacesPageTitle,
		Icon:  "planet",
		View:  func(app *state.App, _ *feature.Registry) { pageView(app, modelFor(app)) },
	})
	r.AddCommand(feature.Command{
		ID:       "spaces.open",
		Title:    func() string { return i18n.Peek("spaces.name") },
		Keywords: "space spaces 空间",
		Run: func(app *state.App) {
			if modelFor(app).selected != "" {
				app.Page.Set("spaces")
			}
		},
	})
}

func spacesPageTitle() string {
	modelsMu.Lock()
	m := lastModel
	modelsMu.Unlock()
	if m != nil {
		if info, ok := m.spaceInfo(m.selected); ok {
			return info.Title
		}
	}
	return i18n.Peek("spaces.name")
}

type Model struct {
	app      *state.App
	win      *mygo.Window
	spaces   []SpaceInfo
	listed   bool
	rev      *ui.Signal[int]
	selected string

	live   map[string]*liveSpace
	opened map[*openSpace]bool
	checks map[string]*check
	waits  map[*frame]bool

	shareOpen    *ui.Signal[bool]
	share        *shareState
	versionsOpen *ui.Signal[bool]
	versions     *versionsState
}

func (m *Model) bump() { m.rev.Update(func(v int) int { return v + 1 }) }

func newModel(app *state.App) *Model {
	m := &Model{
		app: app, rev: ui.NewSignal(0),
		live: map[string]*liveSpace{}, opened: map[*openSpace]bool{},
		checks: map[string]*check{}, waits: map[*frame]bool{},
		shareOpen: ui.NewSignal(false), versionsOpen: ui.NewSignal(false),
	}
	on := func(event string, hear func(raw json.RawMessage)) {
		app.Client.On(event, func(raw json.RawMessage) {
			app.Post(func() { hear(raw) })
		})
	}
	on("spaces", func(raw json.RawMessage) {
		var said struct {
			Spaces []SpaceInfo `json:"spaces"`
		}
		if json.Unmarshal(raw, &said) == nil {
			m.applySpaces(said.Spaces)
		}
	})
	on("space.data", func(raw json.RawMessage) {
		var said dataSaid
		if json.Unmarshal(raw, &said) == nil && m.live[said.Space] != nil {
			m.live[said.Space].hear(said)
		}
	})
	on("space.sessions", func(raw json.RawMessage) {
		var said struct {
			Space    string            `json:"space"`
			Sessions []json.RawMessage `json:"sessions"`
		}
		if json.Unmarshal(raw, &said) == nil && m.live[said.Space] != nil {
			m.live[said.Space].setSessions(said.Sessions)
		}
	})
	on("space.runs", func(raw json.RawMessage) {
		var said struct {
			Space string          `json:"space"`
			Run   json.RawMessage `json:"run"`
		}
		if json.Unmarshal(raw, &said) == nil && m.live[said.Space] != nil {
			m.live[said.Space].addRun(said.Run)
		}
	})
	on("space.again", func(json.RawMessage) {
		for _, l := range m.live {
			l.open()
		}
		m.retryWaiting(false)
	})
	on("space.check", func(raw json.RawMessage) {
		var said struct {
			Space   string `json:"space"`
			Version int    `json:"version"`
		}
		if json.Unmarshal(raw, &said) == nil {
			m.startCheck(said.Space, said.Version)
		}
	})
	app.Client.OnOpen(func() {
		app.Post(func() {
			for _, l := range m.live {
				l.open()
			}
			m.retryWaiting(true)
			m.fetchList()
		})
	})
	return m
}

func (m *Model) retryWaiting(reconnected bool) {
	for f, offline := range m.waits {
		if !reconnected || offline {
			delete(m.waits, f)
			f.load()
		}
	}
}

func (m *Model) applySpaces(list []SpaceInfo) {
	if m.listed && reflect.DeepEqual(list, m.spaces) {
		return
	}
	m.spaces, m.listed = list, true
	m.bump()
	for o := range m.opened {
		o.sync()
	}
	if m.versions != nil {
		m.versions.follow()
	}
}

func (m *Model) fetchList() {
	type listReply struct {
		Spaces []SpaceInfo `json:"spaces"`
	}
	kit.Go(m.app, callTimeout, "space.list", map[string]any{}, func(reply listReply, err error) {
		if err != nil {
			if !m.listed {
				m.listed = true
				m.bump()
			}
			return
		}
		m.applySpaces(reply.Spaces)
	})
}

func (m *Model) spaceInfo(id string) (SpaceInfo, bool) {
	for _, info := range m.spaces {
		if info.Space == id {
			return info, true
		}
	}
	return SpaceInfo{}, false
}
