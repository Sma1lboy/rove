package state

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"rove-native/internal/bridge"
)

func TestResyncTasksAndPrefsDoNotBlockEachOther(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	var prefsCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		var pendingTasks []int64
		prefsAttempted := false
		replyTasks := func() {
			for _, id := range pendingTasks {
				conn.WriteJSON(map[string]any{"id": id, "ok": true, "result": map[string]any{
					"rev":   1,
					"tasks": []map[string]any{{"id": "t1", "title": "One", "label": "One"}},
				}})
			}
			pendingTasks = nil
		}
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID   int64  `json:"id"`
				Op   string `json:"op"`
				Args struct {
					Archived string `json:"archived"`
				} `json:"args"`
			}
			if json.Unmarshal(data, &req) != nil {
				return
			}
			switch req.Op {
			case "hello":
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"protocol": 1}})
			case "prefs.get":
				if prefsCalls.Add(1) == 1 {
					conn.WriteJSON(map[string]any{"id": req.ID, "ok": false, "error": map[string]any{"code": "BOOM", "message": "prefs failed"}})
					prefsAttempted = true
					replyTasks()
					continue
				}
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{
					"prefs":  map[string]any{"themeMode": "dark"},
					"themes": []any{},
				}})
			case "tasks.subscribe":
				if !prefsAttempted {
					pendingTasks = append(pendingTasks, req.ID)
					continue
				}
				replyTasks()
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{
					"rev":   1,
					"tasks": []map[string]any{{"id": "t1", "title": "One", "label": "One"}},
				}})
			default:
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{}})
			}
		}
	}))
	defer srv.Close()

	cfg, err := bridge.ParseConfig(srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	app := New(cfg, "")
	posts := make(chan func(), 64)
	app.mu.Lock()
	app.post = func(fn func()) { posts <- fn }
	app.mu.Unlock()
	app.Start()
	defer app.Close()

	deadline := time.After(3 * time.Second)
	tasksSeen := false
	prefsSeen := false
	for !tasksSeen || !prefsSeen {
		select {
		case fn := <-posts:
			fn()
			if len(app.Tasks.Peek()) == 1 && app.Tasks.Peek()[0].ID == "t1" {
				tasksSeen = true
				if prefsCalls.Load() == 0 {
					t.Fatal("tasks arrived before prefs was even attempted")
				}
			}
			if app.Prefs.Peek().ThemeMode == "dark" {
				prefsSeen = true
			}
		case <-deadline:
			t.Fatalf("timed out: tasksSeen=%v prefsSeen=%v prefsCalls=%d", tasksSeen, prefsSeen, prefsCalls.Load())
		}
	}
	if prefsCalls.Load() < 2 {
		t.Fatalf("prefs.get calls = %d, want a retry after the first failure", prefsCalls.Load())
	}
}
