package contextview

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/meter"
	"rove-native/internal/state"
)

const (
	maxCached = 32
	maxKept   = 12
)

type cached struct {
	session  string
	meter    *meter.Meter
	probedAt time.Time
}

type kept struct {
	At    string       `json:"at"`
	Meter *meter.Meter `json:"meter"`
}

// store belongs to the UI thread.
type store struct {
	app *state.App
	// cache is what the panel last read per session, oldest first.
	cache []cached
	// kept survives a restart: the button's ring and the panel's stale
	// placeholder, newest first.
	kept    []kept
	keptRev *ui.Signal[int]
	// last is what the button asked for, so a rebuilt header asks nothing;
	// seq drops an older answer for the same session.
	last buttonKey
	seq  map[string]int
}

var (
	storesMu sync.Mutex
	stores   = map[*state.App]*store{}
	writeMu  sync.Mutex
)

func storeFor(app *state.App) *store {
	storesMu.Lock()
	defer storesMu.Unlock()
	st := stores[app]
	if st == nil {
		st = &store{app: app, keptRev: ui.NewSignal(0), seq: map[string]int{}}
		if app.StateDir != "" {
			if data, err := os.ReadFile(filepath.Join(app.StateDir, "context.json")); err == nil {
				_ = json.Unmarshal(data, &st.kept)
			}
		}
		stores[app] = st
	}
	return st
}

func (st *store) usage(taskID, tabID string, probe bool) (meter.Reply, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	args := map[string]any{"taskId": taskID, "tabId": tabID, "probe": probe}
	if probe {
		args["background"] = true
	}
	var reply meter.Reply
	err := st.app.Client.Request(ctx, "context.usage", args, &reply)
	return reply, err
}

func (st *store) glance(key buttonKey) {
	if st.last == key {
		return
	}
	st.last = key
	at := key.task + "/" + key.tab
	st.seq[at]++
	seq := st.seq[at]
	go func() {
		reply, err := st.usage(key.task, key.tab, false)
		st.app.Post(func() {
			if st.seq[at] != seq {
				return
			}
			if err != nil {
				if st.last == key {
					st.last = buttonKey{}
				}
				return
			}
			st.keep(at, reply.Meter)
		})
	}()
}

func (st *store) find(session string) (cached, bool) {
	for _, c := range st.cache {
		if c.session == session {
			return c, true
		}
	}
	return cached{}, false
}

func (st *store) remember(session string, m *meter.Meter, probed bool) {
	prev, _ := st.find(session)
	st.cache = slices.DeleteFunc(st.cache, func(c cached) bool { return c.session == session })
	next := cached{session: session, meter: m, probedAt: prev.probedAt}
	if probed {
		next.probedAt = time.Now()
	}
	st.cache = append(st.cache, next)
	if len(st.cache) > maxCached {
		st.cache = st.cache[1:]
	}
}

func (st *store) keptMeter(at string) *meter.Meter {
	for _, k := range st.kept {
		if k.At == at {
			return k.Meter
		}
	}
	return nil
}

func (st *store) keep(at string, m *meter.Meter) {
	if meter.LosesBreakdown(m, st.keptMeter(at)) {
		return
	}
	st.kept = slices.DeleteFunc(st.kept, func(k kept) bool { return k.At == at })
	if m != nil {
		st.kept = slices.Insert(st.kept, 0, kept{At: at, Meter: m})
		st.kept = st.kept[:min(len(st.kept), maxKept)]
	}
	st.keptRev.Set(st.keptRev.Peek() + 1)
	st.save()
}

func (st *store) save() {
	dir := st.app.StateDir
	if dir == "" {
		return
	}
	data, err := json.Marshal(st.kept)
	if err != nil {
		return
	}
	go func() {
		writeMu.Lock()
		defer writeMu.Unlock()
		path := filepath.Join(dir, "context.json")
		if os.MkdirAll(dir, 0o755) != nil || os.WriteFile(path+".tmp", data, 0o600) != nil {
			return
		}
		_ = os.Rename(path+".tmp", path)
	}()
}
