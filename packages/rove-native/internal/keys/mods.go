package keys

import (
	"context"
	"log"
	"sync"
	"time"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var (
	modPaneMu sync.Mutex
	modPaneFn func(app *state.App, reg *feature.Registry, taskID, pane string)
)

func SetModPaneHandler(fn func(app *state.App, reg *feature.Registry, taskID, pane string)) {
	modPaneMu.Lock()
	modPaneFn = fn
	modPaneMu.Unlock()
}

func fireMod(app *state.App, reg *feature.Registry, mod ModChord) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if mod.Kind == "action" {
			if err := app.Client.Request(ctx, "plugin.chordAction", map[string]any{"chord": mod.Chord}, nil); err != nil {
				log.Printf("[rove-native] plugin.chordAction %s: %v", mod.Chord, err)
			}
			return
		}
		taskID := app.Selected.Peek()
		if taskID == "" {
			return
		}
		var reply struct {
			TabID string `json:"tabId"`
		}
		args := map[string]any{"taskId": taskID, "pane": mod.Target}
		modPaneMu.Lock()
		handler := modPaneFn
		modPaneMu.Unlock()
		if handler != nil {
			handler(app, reg, taskID, mod.Target)
			return
		}
		if err := app.Client.Request(ctx, "plugin.paneOpen", args, &reply); err != nil {
			log.Printf("[rove-native] plugin.paneOpen %s: %v", mod.Target, err)
			return
		}
		app.Post(func() { app.Select(taskID) })
	}()
}

func findMod(app *state.App, reg *feature.Registry, candidates []string) (ModChord, bool) {
	snap := For(app).Snapshot()
	if snap == nil || len(snap.Mods) == 0 {
		return ModChord{}, false
	}
	page := app.Page.Peek()
	if page == "worktrees" || page == "update" {
		return ModChord{}, false
	}
	for _, mod := range snap.Mods {
		for _, candidate := range candidates {
			if mod.Chord == candidate {
				return mod, true
			}
		}
	}
	return ModChord{}, false
}

func modsLive(app *state.App) bool {
	if app.PaletteOpen.Peek() || app.HelpOpen.Peek() {
		return false
	}
	page := app.Page.Peek()
	return page != "worktrees" && page != "update"
}
