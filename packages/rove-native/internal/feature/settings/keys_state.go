package settings

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	keymap "rove-native/internal/keys"
	"rove-native/internal/state"
)

type kbRow struct {
	ID         string   `json:"id"`
	Keys       []string `json:"keys"`
	PrefixKeys []string `json:"prefixKeys"`
}

type kbPrefix struct {
	Key          *string  `json:"key"`
	FirstStrokes []string `json:"firstStrokes"`
	TimeoutMs    float64  `json:"timeoutMs"`
}

func (p kbPrefix) keyText() string {
	if p.Key == nil {
		return ""
	}
	return *p.Key
}

type kbMod struct {
	Chord  string `json:"chord"`
	Kind   string `json:"kind"`
	Target string `json:"target"`
}

type kbData struct {
	Path     string          `json:"path"`
	Exists   bool            `json:"exists"`
	Rows     []kbRow         `json:"rows"`
	Prefix   kbPrefix        `json:"prefix"`
	Mods     []kbMod         `json:"mods"`
	Applied  json.RawMessage `json:"applied"`
	Warnings []string        `json:"warnings"`
}

type keysState struct {
	app       *state.App
	ctx       *ui.Context
	data      *ui.Signal[kbData]
	loaded    *ui.Signal[int]
	err       *ui.Signal[string]
	rec       *ui.Signal[recording]
	notice    *ui.Signal[keyNotice]
	askFailed *ui.Signal[bool]
	mu        sync.Mutex
	started   bool
	loading   bool
	pending   bool
}

func keysFor(m *model) *keysState {
	return m.stateOf("keys", func() any {
		k := newKeysState(m.app)
		m.app.Client.OnOpen(func() { k.onOpen() })
		return k
	}).(*keysState)
}

func newKeysState(app *state.App) *keysState {
	return &keysState{
		app:       app,
		data:      ui.NewSignalFunc(kbData{}, nil),
		loaded:    ui.NewSignal(0),
		err:       ui.NewSignal(""),
		rec:       ui.NewSignalFunc(recording{}, nil),
		notice:    ui.NewSignal(keyNotice{}),
		askFailed: ui.NewSignal(false),
	}
}

func (k *keysState) ensure() {
	k.mu.Lock()
	if k.started {
		k.mu.Unlock()
		return
	}
	k.started = true
	k.mu.Unlock()
	go k.load()
}

func (k *keysState) onOpen() {
	k.mu.Lock()
	started := k.started
	k.mu.Unlock()
	if started {
		go k.load()
	}
}

func (k *keysState) load() {
	k.mu.Lock()
	if k.loading {
		k.pending = true
		k.mu.Unlock()
		return
	}
	k.loading = true
	k.mu.Unlock()
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		var data kbData
		err := k.app.Client.Request(ctx, "keybindings.get", nil, &data)
		cancel()
		k.app.Post(func() {
			if err != nil {
				if k.loaded.Peek() == 0 {
					k.err.Set(errorText(err))
					k.loaded.Set(2)
				}
				return
			}
			k.data.Set(data)
			k.err.Set("")
			k.loaded.Set(1)
		})
		k.mu.Lock()
		if !k.pending {
			k.loading = false
			k.mu.Unlock()
			return
		}
		k.pending = false
		k.mu.Unlock()
	}
}

func (k *keysState) toast(message string) {
	if message == "" || k.ctx == nil {
		return
	}
	k.ctx.AddToast(ui.Toast{Title: message, Type: "error"})
}

func (k *keysState) set(id string, args map[string]any) {
	args["id"] = id
	k.notice.Set(keyNotice{})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			OK    bool     `json:"ok"`
			Lines []string `json:"lines"`
		}
		err := k.app.Client.Request(ctx, "keybindings.set", args, &reply)
		k.app.Post(func() {
			lines := strings.Join(reply.Lines, " ")
			switch {
			case err != nil:
				k.toast(tfp("settings.keys.saveFailed", "error", errorText(err)))
			case !reply.OK:
				k.toast(tfp("settings.keys.saveFailed", "error", lines))
			default:
				k.notice.Set(keyNotice{id: id, text: lines})
				keymap.Reload(k.app)
			}
			go k.load()
		})
	}()
}

func (k *keysState) saveReset(id string) {
	k.set(id, map[string]any{"direct": "default", "prefix": "default"})
}
