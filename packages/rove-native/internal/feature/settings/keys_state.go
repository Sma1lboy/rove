package settings

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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
	app        *state.App
	ctx        *ui.Context
	data       *ui.Signal[kbData]
	loaded     *ui.Signal[int]
	err        *ui.Signal[string]
	recordOpen *ui.Signal[bool]
	recordID   *ui.Signal[string]
	recordMode *ui.Signal[string]
	recordErr  *ui.Signal[string]
	mu         sync.Mutex
	started    bool
	loading    bool
	pending    bool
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
		app:        app,
		data:       ui.NewSignalFunc(kbData{}, nil),
		loaded:     ui.NewSignal(0),
		err:        ui.NewSignal(""),
		recordOpen: ui.NewSignal(false),
		recordID:   ui.NewSignal(""),
		recordMode: ui.NewSignal("direct"),
		recordErr:  ui.NewSignal(""),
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

func (k *keysState) notify(message string) {
	if message == "" || k.ctx == nil {
		return
	}
	k.ctx.AddToast(ui.Toast{Title: message})
}

func (k *keysState) save(id, mode string, keys any) {
	args := map[string]any{"id": id}
	if mode == "prefix" {
		args["prefix"] = keys
	} else {
		args["direct"] = keys
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			OK    bool     `json:"ok"`
			Lines []string `json:"lines"`
		}
		err := k.app.Client.Request(ctx, "keybindings.set", args, &reply)
		k.app.Post(func() {
			if err != nil {
				k.toast(tfp("settings.keys.saveFailed", "error", errorText(err)))
				go k.load()
				return
			}
			if !reply.OK {
				lines := strings.Join(reply.Lines, " ")
				if lines == "" {
					lines = i18n.Peek("settings.keys.saveFailed")
				}
				k.toast(lines)
				go k.load()
				return
			}
			if len(reply.Lines) > 0 {
				k.notify(strings.Join(reply.Lines, " "))
			}
			keymap.Reload(k.app)
			go k.load()
		})
	}()
}

func (k *keysState) createFile() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Path    string `json:"path"`
			Created bool   `json:"created"`
		}
		err := k.app.Client.Request(ctx, "keybindings.createFile", nil, &reply)
		k.app.Post(func() {
			if err != nil {
				k.toast(tfp("settings.keys.saveFailed", "error", errorText(err)))
				return
			}
			if reply.Created {
				k.notify(i18n.Peek("settings.keys.created"))
			}
			keymap.Reload(k.app)
			go k.load()
		})
	}()
}

func (k *keysState) saveReset(id string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			OK    bool     `json:"ok"`
			Lines []string `json:"lines"`
		}
		args := map[string]any{"id": id, "direct": "default", "prefix": "default"}
		err := k.app.Client.Request(ctx, "keybindings.set", args, &reply)
		k.app.Post(func() {
			if err != nil {
				k.toast(tfp("settings.keys.saveFailed", "error", errorText(err)))
				go k.load()
				return
			}
			if !reply.OK {
				lines := strings.Join(reply.Lines, " ")
				if lines == "" {
					lines = i18n.Peek("settings.keys.saveFailed")
				}
				k.toast(lines)
				go k.load()
				return
			}
			keymap.Reload(k.app)
			go k.load()
		})
	}()
}

func (k *keysState) startRecord(id, mode string) {
	k.recordID.Set(id)
	k.recordMode.Set(mode)
	k.recordErr.Set("")
	k.recordOpen.Set(true)
}
