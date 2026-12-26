package sessions

import (
	"context"
	"encoding/json"
	"log"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

type GroupMode string

const (
	GroupProject GroupMode = "project"
	GroupState   GroupMode = "state"
	GroupLatest  GroupMode = "latest"
)

var sortOrder = []SortMode{SortActivity, SortRecent, SortAttention, SortName, SortDefault}
var groupOrder = []GroupMode{GroupProject, GroupState, GroupLatest}

type sessionModes struct {
	sort  SortMode
	group GroupMode
}

var (
	modesMu  sync.Mutex
	appModes = map[*state.App]sessionModes{}
)

func modesFor(app *state.App) sessionModes {
	modesMu.Lock()
	defer modesMu.Unlock()
	if m, ok := appModes[app]; ok {
		return m
	}
	return sessionModes{sort: SortRecent, group: GroupProject}
}

func initialModes(app *state.App) sessionModes {
	modesMu.Lock()
	m, ok := appModes[app]
	modesMu.Unlock()
	if ok {
		return m
	}
	m = sessionModes{sort: SortRecent, group: GroupProject}
	st := loadRailFile()
	if sort, ok := validSort(string(st.Sort)); ok {
		m.sort = sort
	}
	if group, ok := validGroup(string(st.Group)); ok {
		m.group = group
	}
	storeModes(app, m)
	return m
}

func storeModes(app *state.App, m sessionModes) {
	modesMu.Lock()
	appModes[app] = m
	modesMu.Unlock()
}

func validSort(v string) (SortMode, bool) {
	for _, mode := range sortOrder {
		if string(mode) == v {
			return mode, true
		}
	}
	return "", false
}

func validGroup(v string) (GroupMode, bool) {
	for _, mode := range groupOrder {
		if string(mode) == v {
			return mode, true
		}
	}
	return "", false
}

func applyModes(app *state.App, sortSig *ui.Signal[SortMode], groupSig *ui.Signal[GroupMode], m sessionModes) {
	storeModes(app, m)
	if sortSig != nil && sortSig.Peek() != m.sort {
		sortSig.Set(m.sort)
	}
	if groupSig != nil && groupSig.Peek() != m.group {
		groupSig.Set(m.group)
	}
}

func changeModes(app *state.App, ctx *ui.Context, sortSig *ui.Signal[SortMode], groupSig *ui.Signal[GroupMode], sort SortMode, group GroupMode, userChanged *bool) {
	prev := modesFor(app)
	next := prev
	if sort != "" {
		next.sort = sort
	}
	if group != "" {
		next.group = group
	}
	if next == prev {
		return
	}
	if userChanged != nil {
		*userChanged = true
	}
	applyModes(app, sortSig, groupSig, next)
	updateRailFile(func(st *railFileState) {
		st.Sort = next.sort
		st.Group = next.group
	})
	go func() {
		var err error
		if next.sort != prev.sort {
			err = savePref(app, "railSort", string(next.sort))
		}
		if err == nil && next.group != prev.group {
			err = savePref(app, "railGroup", string(next.group))
		}
		if err == nil {
			return
		}
		app.Post(func() {
			if modesFor(app) != next {
				return
			}
			applyModes(app, sortSig, groupSig, prev)
			updateRailFile(func(st *railFileState) {
				st.Sort = prev.sort
				st.Group = prev.group
			})
			if ctx != nil {
				ctx.AddToast(ui.Toast{ID: "sessions-pref-error", Type: "error", Title: errorText(err)})
			}
		})
	}()
}

func savePref(app *state.App, key string, value string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return app.Client.Request(ctx, "prefs.set", map[string]any{"key": key, "value": value}, nil)
}

func watchRailPrefs(app *state.App, sortSig *ui.Signal[SortMode], groupSig *ui.Signal[GroupMode], pins *ui.Signal[[]string], userChanged *bool) func() {
	fetch := func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var reply bridge.PrefsReply
			if err := app.Client.Request(ctx, "prefs.get", nil, &reply); err != nil {
				log.Printf("[rove-native] sessions prefs.get: %v", err)
				return
			}
			sortRaw := reply.String("railSort")
			groupRaw := reply.String("railGroup")
			var saved []string
			_ = json.Unmarshal(reply.Prefs["railPins"], &saved)
			app.Post(func() {
				if saved != nil {
					pins.Set(saved)
				}
				if *userChanged {
					return
				}
				next := modesFor(app)
				changed := false
				if sort, ok := validSort(sortRaw); ok && sort != next.sort {
					next.sort = sort
					changed = true
				}
				if group, ok := validGroup(groupRaw); ok && group != next.group {
					next.group = group
					changed = true
				}
				if !changed {
					return
				}
				applyModes(app, sortSig, groupSig, next)
				updateRailFile(func(st *railFileState) {
					st.Sort = next.sort
					st.Group = next.group
				})
			})
		}()
	}
	unsub := app.Client.On("prefs", func(json.RawMessage) { fetch() })
	app.Client.OnOpen(fetch)
	return unsub
}
