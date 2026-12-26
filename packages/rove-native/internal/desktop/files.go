package desktop

import (
	"log"
	"os"
	"sync"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var (
	droppedMu     sync.Mutex
	droppedPaths  []string
	droppedTarget *state.App
)

func HandleDroppedPaths(paths []string) {
	droppedMu.Lock()
	app := droppedTarget
	if app == nil {
		droppedPaths = append(droppedPaths, paths...)
	}
	droppedMu.Unlock()
	if app == nil {
		return
	}
	for _, path := range paths {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			log.Printf("dropped folder: %s", path)
			app.Post(func() { feature.OpenNewSession(app, state.NewSessionSeed{Repo: path}) })
			return
		}
	}
}

func DeliverDrops(app *state.App) {
	droppedMu.Lock()
	droppedTarget = app
	paths := droppedPaths
	droppedPaths = nil
	droppedMu.Unlock()
	HandleDroppedPaths(paths)
}
