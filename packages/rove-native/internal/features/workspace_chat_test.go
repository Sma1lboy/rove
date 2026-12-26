package features

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/gorilla/websocket"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

func testBridgeServer(t *testing.T, task bridge.TaskRow) string {
	t.Helper()
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	alive := true
	readFor := func(tab string) bridge.TranscriptRead {
		index := 0
		if tab == "" {
			tab = "tab-1"
		}
		return bridge.TranscriptRead{
			Source: "history",
			History: &bridge.History{
				SessionID:  "s-" + tab,
				FirstIndex: 0,
				Messages: []bridge.RawMessage{{
					Role:  "assistant",
					Index: &index,
					Blocks: []bridge.RawBlock{{
						Type: "text",
						Text: "hello from " + tab,
					}},
				}},
			},
		}
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			var req struct {
				ID   int64          `json:"id"`
				Op   string         `json:"op"`
				Args map[string]any `json:"args"`
			}
			if err := conn.ReadJSON(&req); err != nil {
				return
			}
			var result any = map[string]any{}
			switch req.Op {
			case "hello":
				result = bridge.Hello{Protocol: 1, RoveVersion: "test", Host: "test", Name: "Test"}
			case "prefs.get":
				result = bridge.PrefsReply{Themes: []bridge.ThemeEntry{}}
			case "tasks.subscribe":
				result = bridge.TasksPayload{Rev: 1, Tasks: []bridge.TaskRow{task}, Gates: []bridge.GateRow{}}
			case "task.tabs":
				result = bridge.TabsReply{Tabs: []bridge.TabRow{
					{ID: "tab-1", Kind: "engine", Title: "Engine One", EngineName: "Claude", Alive: &alive, EngineAlive: &alive},
					{ID: "tab-2", Kind: "engine", Title: "Engine Two", EngineName: "Claude", Alive: &alive, EngineAlive: &alive},
				}}
			case "output.read":
				tab, _ := req.Args["tab"].(string)
				result = readFor(tab)
			case "transcript.subscribe":
				result = map[string]any{"streaming": true}
			case "live.subscribe":
				result = bridge.LiveSubscribeReply{}
			case "context.usage":
				result = bridge.ContextUsageReply{}
			}
			_ = conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": result})
		}
	}))
	t.Cleanup(srv.Close)
	return "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"
}

func TestFullShellChatSwitchDoesNotCrashAndClearsPanelIcons(t *testing.T) {
	i18n.Set("zh")
	url := testBridgeServer(t, bridge.TaskRow{
		ID: "t1", Title: "One", Label: "One",
		Engine: &bridge.Engine{ID: "claude", Name: "Claude Code"},
	})
	app := state.New(bridge.Config{URL: url}, "")
	app.StateDir = t.TempDir()
	app.Select("t1")
	t.Cleanup(app.Close)
	tt := ui.NewTester(shell.View(app, New()), 1280, 820)
	t.Cleanup(tt.Close)

	wait := func(cond func() bool, what string) {
		t.Helper()
		deadline := time.Now().Add(4 * time.Second)
		for {
			tt.Frame()
			if cond() {
				return
			}
			if time.Now().After(deadline) {
				t.Fatalf("timed out waiting for %s; texts=%q", what, tt.Texts())
			}
			time.Sleep(15 * time.Millisecond)
		}
	}
	wait(func() bool {
		_, ok := tt.Find(i18n.Peek("workspace.chatShow"))
		return ok
	}, "workspace chat toggle")
	if err := tt.Click(i18n.Peek("workspace.chatShow")); err != nil {
		t.Fatalf("click chat toggle: %v", err)
	}
	wait(func() bool { return tt.HasText("hello from tab-1") }, "tab-1 chat transcript")
	if err := tt.Click("Engine Two"); err != nil {
		t.Fatalf("click tab two: %v", err)
	}
	wait(func() bool { return tt.HasText("hello from tab-2") && !tt.HasText("hello from tab-1") }, "tab-2 chat transcript")
	if err := tt.Click("Engine One"); err != nil {
		t.Fatalf("click tab one: %v", err)
	}
	wait(func() bool { return tt.HasText("hello from tab-1") && !tt.HasText("hello from tab-2") }, "back to tab-1 chat transcript")
	chatRect, ok := tt.Find(i18n.Peek("workspace.chatHide"))
	if !ok {
		t.Fatal("chat toggle hidden after switch")
	}
	for _, key := range []string{"files.panelTitle", "browser.panelTitle", "sessions.panelTitle"} {
		panelRect, ok := tt.Find(i18n.Peek(key))
		if !ok {
			continue
		}
		if chatRect.X < panelRect.X+panelRect.W && panelRect.X < chatRect.X+chatRect.W &&
			chatRect.Y < panelRect.Y+panelRect.H && panelRect.Y < chatRect.Y+chatRect.H {
			t.Fatalf("chat toggle %+v overlaps panel %s %+v", chatRect, key, panelRect)
		}
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("owned writes: %v", w)
	}
}

func TestFullShellRestoresSavedTabAndFallsBack(t *testing.T) {
	for _, tc := range []struct {
		name  string
		saved string
		want  string
		not   string
	}{
		{"restores existing tab", "tab-2", "hello from tab-2", "hello from tab-1"},
		{"falls back when saved tab is gone", "tab-9", "hello from tab-1", "hello from tab-2"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			i18n.Set("zh")
			t.Setenv("ROVE_NATIVE_STATE_DIR", t.TempDir())
			url := testBridgeServer(t, bridge.TaskRow{
				ID: "t1", Title: "One", Label: "One",
				Engine: &bridge.Engine{ID: "claude", Name: "Claude Code"},
			})
			first := state.New(bridge.Config{URL: url}, "")
			first.Select("t1")
			first.SetBootTab("t1", tc.saved)
			first.Close()

			app := state.New(bridge.Config{URL: url}, "")
			defer app.Close()
			tt := ui.NewTester(shell.View(app, New()), 1280, 820)
			t.Cleanup(tt.Close)
			deadline := time.Now().Add(4 * time.Second)
			for {
				tt.Frame()
				if tt.HasText("Engine One") && tt.HasText("Engine Two") {
					break
				}
				if time.Now().After(deadline) {
					t.Fatalf("timed out waiting for tabs; texts=%q", tt.Texts())
				}
				time.Sleep(15 * time.Millisecond)
			}
			if err := tt.Click(i18n.Peek("workspace.chatShow")); err != nil {
				t.Fatalf("click chat toggle: %v", err)
			}
			for {
				tt.Frame()
				if tt.HasText(tc.want) && !tt.HasText(tc.not) {
					break
				}
				if time.Now().After(deadline) {
					t.Fatalf("timed out waiting for %s; texts=%q", tc.want, tt.Texts())
				}
				time.Sleep(15 * time.Millisecond)
			}
			if tc.saved == "tab-9" && app.BootTab("t1") != "tab-1" {
				t.Fatalf("fallback tab not recorded: %q", app.BootTab("t1"))
			}
		})
	}
}
