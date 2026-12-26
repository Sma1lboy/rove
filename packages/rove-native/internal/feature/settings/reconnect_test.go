package settings

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/gorilla/websocket"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type testBridge struct {
	srv     *httptest.Server
	mu      sync.Mutex
	prefs   map[string]json.RawMessage
	keys    []kbRow
	engines []engineInfo
	ops     []string
	tabArgs map[string]any
	conns   map[*websocket.Conn]struct{}
	opens   int
}

func rawPrefs(values map[string]any) map[string]json.RawMessage {
	out := make(map[string]json.RawMessage, len(values))
	for k, v := range values {
		raw, err := json.Marshal(v)
		if err != nil {
			panic(err)
		}
		out[k] = raw
	}
	return out
}

func newTestBridge(t *testing.T, prefs map[string]any) *testBridge {
	t.Helper()
	b := &testBridge{
		prefs: rawPrefs(prefs),
		keys:  []kbRow{{ID: "sidebar.new", Keys: []string{"n"}}},
		conns: map[*websocket.Conn]struct{}{},
	}
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	b.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		b.mu.Lock()
		b.conns[conn] = struct{}{}
		b.mu.Unlock()
		defer func() {
			b.mu.Lock()
			delete(b.conns, conn)
			b.mu.Unlock()
			conn.Close()
		}()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID   int64          `json:"id"`
				Op   string         `json:"op"`
				Args map[string]any `json:"args"`
			}
			if json.Unmarshal(data, &req) != nil {
				return
			}
			b.mu.Lock()
			b.ops = append(b.ops, req.Op)
			if req.Op == "tab.new" {
				b.tabArgs = req.Args
			}
			b.mu.Unlock()
			var result any = map[string]any{}
			switch req.Op {
			case "hello":
				b.mu.Lock()
				b.opens++
				b.mu.Unlock()
				result = map[string]any{"protocol": 1, "roveVersion": "0.9.0", "name": "test"}
			case "prefs.get":
				b.mu.Lock()
				prefs := make(map[string]json.RawMessage, len(b.prefs))
				for k, v := range b.prefs {
					prefs[k] = v
				}
				b.mu.Unlock()
				result = map[string]any{
					"prefs":   prefs,
					"options": map[string]any{},
					"info":    map[string]any{},
					"themes":  []any{},
				}
			case "keybindings.get":
				b.mu.Lock()
				rows := append([]kbRow(nil), b.keys...)
				b.mu.Unlock()
				result = kbData{Path: "/tmp/keybindings.yaml", Exists: true, Rows: rows}
			case "tasks.subscribe":
				result = map[string]any{"rev": 1, "tasks": []any{}}
			case "engines.settings":
				b.mu.Lock()
				engines := append([]engineInfo(nil), b.engines...)
				b.mu.Unlock()
				result = enginesData{Engines: engines}
			case "engines.hooks.install":
				b.mu.Lock()
				for i := range b.engines {
					if b.engines[i].Hooks != "unsupported" {
						b.engines[i].Hooks = "installed"
					}
				}
				b.mu.Unlock()
			case "engines.hooks.uninstall":
				b.mu.Lock()
				for i := range b.engines {
					if b.engines[i].Hooks != "unsupported" {
						b.engines[i].Hooks = "not-installed"
					}
				}
				b.mu.Unlock()
			case "task.openScratch":
				result = map[string]any{"taskId": "scratch-1"}
			case "tab.new":
				result = map[string]any{"tabId": "tab-1"}
			}
			if err := conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": result}); err != nil {
				return
			}
		}
	}))
	return b
}

func (b *testBridge) setPrefs(values map[string]any) {
	raw := rawPrefs(values)
	b.mu.Lock()
	for k, v := range raw {
		b.prefs[k] = v
	}
	b.mu.Unlock()
}

func (b *testBridge) setKeys(rows []kbRow) {
	b.mu.Lock()
	b.keys = append([]kbRow(nil), rows...)
	b.mu.Unlock()
}

func (b *testBridge) drop() {
	b.mu.Lock()
	conns := make([]*websocket.Conn, 0, len(b.conns))
	for conn := range b.conns {
		conns = append(conns, conn)
	}
	b.mu.Unlock()
	for _, conn := range conns {
		conn.Close()
	}
}

func (b *testBridge) setEngines(engines []engineInfo) {
	b.mu.Lock()
	b.engines = append([]engineInfo(nil), engines...)
	b.mu.Unlock()
}

func (b *testBridge) hasOp(op string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, got := range b.ops {
		if got == op {
			return true
		}
	}
	return false
}

func (b *testBridge) tabType() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.tabArgs == nil {
		return ""
	}
	if v, ok := b.tabArgs["type"].(string); ok {
		return v
	}
	return ""
}

func (b *testBridge) openCount() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.opens
}

func startLiveSettings(t *testing.T, prefs map[string]any) (*testBridge, *state.App, *model, *ui.Tester) {
	t.Helper()
	i18n.Set("zh")
	b := newTestBridge(t, prefs)
	cfg, err := bridge.ParseConfig(b.srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	app := state.New(cfg, "")
	t.Cleanup(func() {
		app.Close()
		b.srv.Close()
		i18n.Set("zh")
	})
	m := modelFor(app, &feature.Registry{})
	tt := ui.NewTester(testerView(app), 1280, 900)
	tt.Frame()
	app.Start()
	waitSettings(t, tt, "initial load", func() bool {
		return m.loaded.Peek() == 1 && m.current().str("themeMode", "") == "dark"
	})
	return b, app, m, tt
}

func waitSettings(t *testing.T, tt *ui.Tester, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		tt.Frame()
		if ok() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		runtime.Gosched()
		time.Sleep(10 * time.Millisecond)
	}
}

func TestSettingsAutoReloadsAfterReconnect(t *testing.T) {
	b, _, m, tt := startLiveSettings(t, map[string]any{
		"locale": "zh", "themeMode": "dark", "shell": "", "tabStrip": "never",
	})
	m.section.Set("keys")
	tt.Frame()
	ks := keysFor(m)
	waitSettings(t, tt, "keys section load", func() bool {
		return ks.loaded.Peek() == 1 && len(ks.data.Peek().Rows) == 1 && len(ks.data.Peek().Rows[0].Keys) == 1 && ks.data.Peek().Rows[0].Keys[0] == "n"
	})

	b.setPrefs(map[string]any{"themeMode": "light", "shell": "/bin/fish"})
	b.setKeys([]kbRow{{ID: "sidebar.new", Keys: []string{"x"}}})
	b.drop()

	waitSettings(t, tt, "reconnect reload", func() bool {
		return b.openCount() >= 2 &&
			m.current().str("themeMode", "") == "light" &&
			m.current().str("shell", "") == "/bin/fish" &&
			len(ks.data.Peek().Rows) == 1 &&
			len(ks.data.Peek().Rows[0].Keys) == 1 &&
			ks.data.Peek().Rows[0].Keys[0] == "x"
	})
}

func TestReconnectKeepsUnsavedInput(t *testing.T) {
	b, _, m, tt := startLiveSettings(t, map[string]any{
		"locale": "zh", "themeMode": "dark", "shell": "", "monoFont": "", "tabStrip": "never",
	})
	label := i18n.T("settings.general.worktreeCustom")
	field, ok := tt.AccessByRole(ui.RoleTextField, label)
	if !ok {
		t.Fatalf("worktree custom text field not found")
	}
	tt.ClickAt(field.Bounds.Center())
	tt.Frame()
	tt.Type("/tmp/unsaved-worktree")
	field, ok = tt.AccessByRole(ui.RoleTextField, label)
	if !ok || field.Value != "/tmp/unsaved-worktree" {
		t.Fatalf("typed value = %q, ok = %v", field.Value, ok)
	}

	b.setPrefs(map[string]any{"monoFont": "JetBrains Mono", "shell": "/bin/fish"})
	b.drop()
	waitSettings(t, tt, "reconnect reload", func() bool {
		return b.openCount() >= 2 && m.current().str("monoFont", "") == "JetBrains Mono"
	})

	if got := m.current().str("shell", ""); got != "/bin/fish" {
		t.Fatalf("reloaded shell pref = %q, want /bin/fish", got)
	}
	field, ok = tt.AccessByRole(ui.RoleTextField, label)
	if !ok || field.Value != "/tmp/unsaved-worktree" {
		t.Fatalf("unsaved input after reconnect = %q, ok = %v", field.Value, ok)
	}
}

func TestErrorTextLocalizesNotConnected(t *testing.T) {
	t.Cleanup(func() { i18n.Set("zh") })
	i18n.Set("zh")
	zh := errorText(bridge.ErrNotConnected)
	if zh != i18n.T("settings.error.notConnected") || strings.Contains(strings.ToLower(zh), "bridge is not connected") {
		t.Fatalf("zh disconnected text = %q", zh)
	}
	i18n.Set("en")
	en := errorText(bridge.ErrNotConnected)
	if en != i18n.T("settings.error.notConnected") || en == zh || strings.Contains(strings.ToLower(en), "bridge is not connected") {
		t.Fatalf("en disconnected text = %q", en)
	}
	if got := errorText(fmt.Errorf("prefs.get: %w", bridge.ErrNotConnected)); got != en {
		t.Fatalf("wrapped disconnected text = %q, want %q", got, en)
	}
}

func TestEngineIntegrationsAndAbsentInstall(t *testing.T) {
	b, app, m, tt := startLiveSettings(t, map[string]any{
		"locale": "zh", "themeMode": "dark", "shell": "", "tabStrip": "never",
	})
	b.setEngines([]engineInfo{
		{ID: "claude", Name: "Claude Code", Enabled: true, Binary: "claude", BinaryFound: new(true), Hooks: "not-installed", Skill: "unsupported"},
		{ID: "gemini", Name: "Gemini CLI", Binary: "gemini", BinaryFound: new(false), Install: new("npm install -g @google/gemini-cli"), Hooks: "unsupported", Skill: "unsupported"},
	})
	m.section.Set("engines")
	tt.Frame()
	es := enginesFor(m)
	waitSettings(t, tt, "engines load", func() bool {
		return es.loaded.Peek() == 1 && len(es.data.Peek().Engines) == 2 && tt.HasText("安装缺失的（1）")
	})

	if err := tt.Click("安装缺失的（1）"); err != nil {
		t.Fatalf("click hooks install: %v", err)
	}
	waitSettings(t, tt, "hooks install request", func() bool {
		return b.hasOp("engines.hooks.install")
	})
	waitSettings(t, tt, "hooks installed data", func() bool {
		return es.data.Peek().Engines[0].Hooks == "installed"
	})
	waitSettings(t, tt, "hooks up to date label", func() bool {
		return tt.HasText("全部已是最新")
	})
	if err := tt.Click("全部移除（1）"); err != nil {
		t.Fatalf("click hooks uninstall: %v", err)
	}
	waitSettings(t, tt, "hooks uninstall", func() bool {
		return b.hasOp("engines.hooks.uninstall") && es.data.Peek().Engines[0].Hooks == "not-installed"
	})

	es.installCommand("npm install -g @google/gemini-cli")
	waitSettings(t, tt, "engine install shell", func() bool {
		return b.hasOp("task.openScratch") && b.hasOp("tab.new") && b.tabType() == "npm install -g @google/gemini-cli"
	})
	if got := app.Selected.Peek(); got != "scratch-1" {
		t.Fatalf("selected task after install = %q, want scratch-1", got)
	}
}

func TestSyncVoiceKeepsUnsavedEdits(t *testing.T) {
	_, m := testModel(t)
	st := voiceFor(m)
	st.load.data.Set(voiceStatus{Setup: &voiceSetup{
		Backend: "cloud",
		Cloud:   &voiceCloud{BaseURL: "https://old.example/v1", Model: "old-model"},
	}})
	syncVoice(st)
	st.baseURL.Set("")
	st.model.Set("draft-model")
	st.load.data.Set(voiceStatus{Setup: &voiceSetup{
		Backend: "cloud",
		Cloud:   &voiceCloud{BaseURL: "https://new.example/v1", Model: "new-model"},
	}})
	syncVoice(st)
	st.load.data.Set(voiceStatus{Setup: &voiceSetup{
		Backend: "cloud",
		Cloud:   &voiceCloud{BaseURL: "https://third.example/v1", Model: "third-model"},
	}})
	syncVoice(st)
	if st.baseURL.Peek() != "" || st.model.Peek() != "draft-model" {
		t.Fatalf("unsaved voice edits after reload = %q / %q", st.baseURL.Peek(), st.model.Peek())
	}
}
