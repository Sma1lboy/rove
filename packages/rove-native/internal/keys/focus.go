package keys

import (
	"slices"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type focusEntry struct {
	sidebar   func()
	workspace func()
	files     func()
}

var (
	focusMu sync.Mutex
	focuses = map[*state.App]*focusEntry{}
)

func focusFor(app *state.App) *focusEntry {
	focusMu.Lock()
	defer focusMu.Unlock()
	entry := focuses[app]
	if entry == nil {
		entry = &focusEntry{}
		focuses[app] = entry
	}
	return entry
}

func SetFocusTarget(app *state.App, surface Surface, fn func()) {
	entry := focusFor(app)
	focusMu.Lock()
	defer focusMu.Unlock()
	switch surface {
	case SurfaceSidebar:
		entry.sidebar = fn
	case SurfaceWorkspace:
		entry.workspace = fn
	case SurfaceFiles:
		entry.files = fn
	}
}

func clearFocus(app *state.App) {
	focusMu.Lock()
	delete(focuses, app)
	focusMu.Unlock()
}

func FocusSurface(app *state.App, surface Surface) {
	entry := focusFor(app)
	focusMu.Lock()
	var fn func()
	switch surface {
	case SurfaceSidebar:
		fn = entry.sidebar
	case SurfaceWorkspace:
		fn = entry.workspace
	case SurfaceFiles:
		fn = entry.files
	}
	focusMu.Unlock()
	if store := For(app); store != nil {
		store.SetSurface(surface)
	}
	if fn != nil {
		fn()
	}
}

type FocusDirection int

const (
	FocusNext FocusDirection = 1
	FocusPrev FocusDirection = -1
)

func FocusPane(app *state.App, reg *feature.Registry, dir FocusDirection) {
	entry := focusFor(app)
	focusMu.Lock()
	order := make([]func(), 0, 3)
	hasFiles := false
	if reg != nil {
		if _, ok := reg.Panel(app.RightPanel.Peek()); ok {
			hasFiles = entry.files != nil
		}
	}
	if entry.sidebar != nil {
		order = append(order, entry.sidebar)
	}
	if entry.workspace != nil {
		order = append(order, entry.workspace)
	}
	if hasFiles {
		order = append(order, entry.files)
	}
	focusMu.Unlock()
	if len(order) == 0 {
		return
	}
	surface := For(app).Surface()
	current := 0
	switch surface {
	case SurfaceSidebar:
		current = 0
	case SurfaceWorkspace:
		if entry.sidebar != nil && entry.workspace != nil {
			current = 1
		}
	case SurfaceFiles:
		if hasFiles {
			current = len(order) - 1
		}
	}
	next := current + int(dir)
	if next < 0 {
		next = 0
	}
	if next >= len(order) {
		next = len(order) - 1
	}
	target := order[next]
	switch {
	case next == 0 && entry.sidebar != nil:
		For(app).SetSurface(SurfaceSidebar)
	case hasFiles && next == len(order)-1:
		For(app).SetSurface(SurfaceFiles)
	default:
		For(app).SetSurface(SurfaceWorkspace)
	}
	target()
}

type trackedSurface struct {
	surface Surface
	el      ui.Element
}

var (
	trackMu sync.Mutex
	tracked = map[*state.App][]*trackedSurface{}
)

func TrackSurface(app *state.App, surface Surface, el ui.Element) {
	own := &trackedSurface{surface: surface, el: el}
	trackMu.Lock()
	tracked[app] = append(tracked[app], own)
	trackMu.Unlock()
	ui.OnCleanup(func() {
		trackMu.Lock()
		defer trackMu.Unlock()
		tracked[app] = slices.DeleteFunc(tracked[app], func(e *trackedSurface) bool { return e == own })
		if len(tracked[app]) == 0 {
			delete(tracked, app)
		}
	})
	ui.Watch(func() Surface {
		trackMu.Lock()
		entries := slices.Clone(tracked[app])
		trackMu.Unlock()
		best := SurfaceNone
		bestRank := -1
		for _, e := range entries {
			if !e.el.FocusWithin() {
				continue
			}
			rank := 0
			switch e.surface {
			case SurfaceWorkspace:
				rank = 1
			case SurfaceSidebar:
				rank = 2
			case SurfaceFiles:
				rank = 3
			case SurfaceTerminal:
				rank = 4
			}
			if rank > bestRank {
				bestRank = rank
				best = e.surface
			}
		}
		return best
	}, func(best, _ Surface) {
		store := For(app)
		switch {
		case store == nil:
		case best != SurfaceNone:
			store.SetSurface(best)
		case store.surface.Peek() != SurfaceWorkspace:
			store.surface.Set(SurfaceWorkspace)
		}
	})
}
