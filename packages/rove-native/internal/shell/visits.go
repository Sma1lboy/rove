package shell

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const visitLimit = 20

func visitsPath(app *state.App) string {
	if app.StateDir == "" {
		return ""
	}
	return filepath.Join(app.StateDir, "visits.json")
}

func loadVisits(app *state.App) []string {
	var ids []string
	if data, err := os.ReadFile(visitsPath(app)); err == nil {
		_ = json.Unmarshal(data, &ids)
	}
	return ids
}

func watchVisits(app *state.App) *ui.Signal[[]string] {
	visits := ui.NewSignalFunc(loadVisits(app), slices.Equal)
	pending := make(chan []string, 1)
	go func() {
		for ids := range pending {
			saveVisits(app, ids)
		}
	}()
	ui.OnCleanup(func() { close(pending) })
	record := func(id string) {
		if id == "" {
			return
		}
		next := append([]string{id}, slices.DeleteFunc(slices.Clone(visits.Peek()), func(seen string) bool { return seen == id })...)
		next = next[:min(len(next), visitLimit)]
		if slices.Equal(next, visits.Peek()) {
			return
		}
		visits.Set(next)
		select {
		case <-pending:
		default:
		}
		pending <- next
	}
	record(app.Selected.Peek())
	ui.Watch(app.Selected.Get, func(id, _ string) { record(id) })
	return visits
}

func saveVisits(app *state.App, ids []string) {
	path := visitsPath(app)
	if path == "" {
		return
	}
	data, err := json.Marshal(ids)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		log.Printf("[rove-native] visits: %v", err)
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		log.Printf("[rove-native] visits: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[rove-native] visits: %v", err)
	}
}
