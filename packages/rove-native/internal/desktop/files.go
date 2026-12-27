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
	droppedShow   func()
)

func HandleDroppedPaths(paths []string) {
	droppedMu.Lock()
	app, show := droppedTarget, droppedShow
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
			show()
			app.Post(func() { feature.OpenNewSession(app, state.NewSessionSeed{Repo: path}) })
			return
		}
	}
}

func DeliverDrops(app *state.App, show func()) {
	droppedMu.Lock()
	droppedTarget, droppedShow = app, show
	paths := droppedPaths
	droppedPaths = nil
	droppedMu.Unlock()
	HandleDroppedPaths(paths)
}
