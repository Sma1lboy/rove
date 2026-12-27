package mods

import (
	"context"
	"maps"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type entry struct {
	sig *ui.Signal[map[string]bool]
	app *state.App
}

var (
	mu       sync.Mutex
	byApp    = map[*state.App]*entry{}
	reloadMu sync.Mutex
	reload   = map[*state.App]bool{}
)

func tracker(app *state.App) *entry {
	mu.Lock()
	e := byApp[app]
	if e != nil {
		mu.Unlock()
		return e
	}
	e = &entry{sig: ui.NewSignalFunc(map[string]bool(nil), maps.Equal), app: app}
	byApp[app] = e
	mu.Unlock()
	app.Client.OnOpen(func() { Reload(app) })
	go fetch(e)
	return e
}

func fetch(e *entry) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		Mods []struct {
			ID        string `json:"id"`
			Installed bool   `json:"installed"`
		} `json:"mods"`
	}
	if err := e.app.Client.Request(ctx, "builtinMods.list", map[string]any{}, &reply); err != nil {
		return
	}
	next := map[string]bool{}
	for _, m := range reply.Mods {
		next[m.ID] = m.Installed
	}
	e.app.Post(func() {
		old := e.sig.Peek()
		if old != nil && maps.Equal(old, next) {
			return
		}
		e.sig.Set(next)
	})
}

func Reload(app *state.App) {
	e := tracker(app)
	reloadMu.Lock()
	if reload[app] {
		reloadMu.Unlock()
		return
	}
	reload[app] = true
	reloadMu.Unlock()
	go func() {
		defer func() {
			reloadMu.Lock()
			delete(reload, app)
			reloadMu.Unlock()
		}()
		fetch(e)
	}()
}

func Installed(app *state.App, id string) bool {
	e := tracker(app)
	m := e.sig.Get()
	if m == nil {
		return true
	}
	v, ok := m[id]
	if !ok {
		return true
	}
	return v
}
