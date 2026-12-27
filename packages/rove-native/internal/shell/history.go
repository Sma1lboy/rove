package shell

import (
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type navPlace struct {
	kind string
	id   string
}

type historyState struct {
	rev     *ui.Signal[int]
	entries []navPlace
	at      int
}

const historyLimit = 50

var (
	historyMu sync.Mutex
	histories = map[*state.App]*historyState{}
)

func historyFor(app *state.App) *historyState {
	historyMu.Lock()
	defer historyMu.Unlock()
	h := histories[app]
	if h == nil {
		h = &historyState{at: -1, rev: ui.NewSignal(0)}
		histories[app] = h
	}
	return h
}

func currentNavPlace(app *state.App) (navPlace, bool) {
	if id := app.Page.Peek(); id != "" {
		return navPlace{kind: "page", id: id}, true
	}
	if id := app.Selected.Peek(); id != "" {
		return navPlace{kind: "task", id: id}, true
	}
	return navPlace{}, false
}

func sameNavPlace(a, b navPlace) bool {
	return a.kind == b.kind && a.id == b.id
}

func recordNavPlace(app *state.App) {
	place, ok := currentNavPlace(app)
	if !ok {
		return
	}
	h := historyFor(app)
	historyMu.Lock()
	defer historyMu.Unlock()
	if len(h.entries) == 0 && place.kind == "page" && place.id == app.BlankPage() && (app.AutoBlank() || !app.Loaded.Peek()) {
		return
	}
	if h.at >= 0 && h.at < len(h.entries) && sameNavPlace(h.entries[h.at], place) {
		h.entries[h.at] = place
		return
	}
	next := append(append([]navPlace{}, h.entries[:h.at+1]...), place)
	if len(next) > historyLimit {
		next = next[len(next)-historyLimit:]
	}
	h.entries = next
	h.at = len(next) - 1
	app.Post(func() { h.rev.Update(func(n int) int { return n + 1 }) })
}

func initHistory(app *state.App) {
	historyFor(app)
	recordNavPlace(app)
	ui.Watch(app.Page.Get, func(_, _ string) { recordNavPlace(app) })
	ui.Watch(app.Selected.Get, func(_, _ string) { recordNavPlace(app) })
	ui.OnCleanup(func() {
		historyMu.Lock()
		delete(histories, app)
		historyMu.Unlock()
	})
}

func navPlaceLive(app *state.App, place navPlace) bool {
	if place.kind == "page" {
		return place.id != ""
	}
	tasks := app.Tasks.Peek()
	if len(tasks) == 0 {
		return false
	}
	for _, task := range tasks {
		if task.ID == place.id {
			return !task.Deleting
		}
	}
	return false
}

func historyStep(app *state.App, dir int) int {
	h := historyFor(app)
	historyMu.Lock()
	at := h.at
	entries := append([]navPlace{}, h.entries...)
	historyMu.Unlock()
	here, hasHere := currentNavPlace(app)
	for i := at + dir; i >= 0 && i < len(entries); i += dir {
		place := entries[i]
		if !navPlaceLive(app, place) {
			continue
		}
		if hasHere && sameNavPlace(here, place) {
			continue
		}
		return i
	}
	return -1
}

func historyCan(app *state.App, dir int) bool {
	// historyStep only peeks; these reads make the button follow.
	historyFor(app).rev.Get()
	app.Page.Get()
	app.Selected.Get()
	app.Tasks.Get()
	return historyStep(app, dir) >= 0
}

func historyGo(app *state.App, dir int) {
	to := historyStep(app, dir)
	if to < 0 {
		return
	}
	h := historyFor(app)
	historyMu.Lock()
	if to >= len(h.entries) {
		historyMu.Unlock()
		return
	}
	place := h.entries[to]
	h.at = to
	historyMu.Unlock()
	if place.kind == "page" {
		app.Page.Set(place.id)
		return
	}
	app.Select(place.id)
}
