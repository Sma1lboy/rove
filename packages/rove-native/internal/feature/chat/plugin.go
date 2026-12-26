package chat

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type embedEntry struct {
	model   *Model
	taskID  string
	tabID   string
	mu      sync.Mutex
	mounted bool
}

type embedApp struct {
	mu      sync.Mutex
	entries map[string]*embedEntry
}

var (
	embedMu   sync.Mutex
	embedApps = map[*state.App]*embedApp{}
)

func embeddedApp(app *state.App) *embedApp {
	embedMu.Lock()
	defer embedMu.Unlock()
	if a := embedApps[app]; a != nil {
		return a
	}
	a := &embedApp{entries: map[string]*embedEntry{}}
	embedApps[app] = a
	app.Client.On("transcript.update", func(raw json.RawMessage) {
		var ev bridge.TranscriptUpdate
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		a.mu.Lock()
		var targets []*embedEntry
		if ev.Tab != "" {
			if e := a.entries[ev.TaskID+"::"+ev.Tab]; e != nil {
				targets = []*embedEntry{e}
			}
		} else {
			prefix := ev.TaskID + "::"
			for key, e := range a.entries {
				if strings.HasPrefix(key, prefix) {
					targets = append(targets, e)
				}
			}
		}
		a.mu.Unlock()
		for _, e := range targets {
			m, update := e.model, ev
			m.dispatch(func() { m.applyUpdate(update) })
		}
	})
	app.Client.OnOpen(func() {
		a.mu.Lock()
		targets := make([]*embedEntry, 0, len(a.entries))
		for _, e := range a.entries {
			targets = append(targets, e)
		}
		a.mu.Unlock()
		for _, e := range targets {
			e.mu.Lock()
			mounted := e.mounted
			e.mu.Unlock()
			if !mounted {
				continue
			}
			m := e.model
			m.dispatch(func() { m.reconnect() })
		}
	})
	return a
}

func embeddedModel(app *state.App, r *feature.Registry, taskID, tabID string) *embedEntry {
	hub := embeddedApp(app)
	hub.mu.Lock()
	key := taskID + "::" + tabID
	if e := hub.entries[key]; e != nil {
		if r != nil {
			e.model.registry = r
		}
		hub.mu.Unlock()
		return e
	}
	hub.mu.Unlock()
	m := &Model{
		app:          app,
		registry:     r,
		sessions:     map[string]*session{},
		Entries:      ui.NewSignalFunc([]*Entry(nil), slices.Equal),
		Status:       ui.NewSignal(StatusIdle),
		ErrMsg:       ui.NewSignal(""),
		Older:        ui.NewSignal(""),
		LoadingOlder: ui.NewSignal(false),
		Sending:      ui.NewSignal(false),
		Draft:        ui.NewSignal(""),
		Attachments:  ui.NewSignalFunc([]feature.Attachment(nil), slices.Equal),
	}
	m.setMarkdownTheme()
	entry := &embedEntry{model: m, taskID: taskID, tabID: tabID}
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if am, ok := args.(map[string]any); ok {
			switch op {
			case "output.read", "transcript.subscribe", "transcript.unsubscribe", "tab.send":
				cp := make(map[string]any, len(am)+1)
				for k, v := range am {
					cp[k] = v
				}
				cp["tab"] = tabID
				args = cp
			}
		}
		switch op {
		case "transcript.subscribe":
			entry.mu.Lock()
			err := app.Client.Request(ctx, op, args, out)
			entry.mu.Unlock()
			return err
		case "transcript.unsubscribe":
			entry.mu.Lock()
			if entry.mounted {
				entry.mu.Unlock()
				return nil
			}
			err := app.Client.Request(ctx, op, args, out)
			entry.mu.Unlock()
			return err
		}
		return app.Client.Request(ctx, op, args, out)
	}
	hub.mu.Lock()
	if existing := hub.entries[key]; existing != nil {
		hub.mu.Unlock()
		return existing
	}
	hub.entries[key] = entry
	hub.mu.Unlock()
	return entry
}

func Embedded(app *state.App, r *feature.Registry, taskID string, tabID string, focused func() bool, onEmpty func()) {
	if c := ui.Current(); c != nil {
		entry := embeddedModel(app, r, taskID, tabID)
		m := entry.model
		entry.mu.Lock()
		entry.mounted = true
		entry.mu.Unlock()
		m.ctx = c
		app.Attach(c)
		app.Post(func() {
			entry.mu.Lock()
			mounted := entry.mounted
			entry.mu.Unlock()
			if !mounted {
				return
			}
			m.Select(taskID)
			if sess := m.session(taskID); sess != nil && sess.status == StatusEmpty && len(sess.pending) == 0 {
				m.Retry()
			}
		})
		ui.OnCleanup(func() {
			entry.mu.Lock()
			entry.mounted = false
			entry.mu.Unlock()
			s := m.session(taskID)
			if s == nil || !s.subscribed {
				return
			}
			s.subscribed = false
			go m.unsubscribe(taskID)
		})
		if onEmpty != nil {
			ui.Watch(m.Status.Get, func(st, _ Status) {
				if st == StatusEmpty {
					app.Post(onEmpty)
				}
			})
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(s.Palette.Background),
		).Children(func() {
			thread(app, m)
			composer(app, m)
		})
		if focused != nil && focused() {
			app.Post(func() { m.focusInput() })
		}
	}
}
