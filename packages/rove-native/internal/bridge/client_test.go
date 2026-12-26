package bridge

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func waitFor(t *testing.T, ch <-chan Status, want State) Status {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		select {
		case s := <-ch:
			if s.State == want {
				return s
			}
		case <-deadline:
			t.Fatalf("timed out waiting for state %d", want)
		}
	}
}

func TestClientRequestReplyEventAndRefusal(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID int64  `json:"id"`
				Op string `json:"op"`
			}
			if json.Unmarshal(data, &req) != nil {
				return
			}
			switch req.Op {
			case "hello":
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"protocol": 1, "roveVersion": "0.9.352", "name": "test-box"}})
			case "ping":
				conn.WriteJSON(map[string]any{"event": "pong", "data": map[string]any{"n": 7}})
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"pong": true}})
			case "fail":
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": false, "error": map[string]any{"code": "BAD_ARGS", "message": "nope"}})
			}
		}
	}))
	defer srv.Close()

	cfg, err := ParseConfig(srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	c := NewClient(cfg)
	statuses := make(chan Status, 16)
	c.OnStatus(func(s Status) { statuses <- s })
	c.Start()
	defer c.Close()
	s := waitFor(t, statuses, StateOpen)
	if s.Hello == nil || s.Hello.Name != "test-box" || s.Hello.Protocol != ProtocolVersion {
		t.Fatalf("hello = %+v", s.Hello)
	}

	events := make(chan int, 1)
	c.On("pong", func(raw json.RawMessage) {
		var d struct {
			N int `json:"n"`
		}
		_ = json.Unmarshal(raw, &d)
		events <- d.N
	})
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	var out struct {
		Pong bool `json:"pong"`
	}
	if err := c.Request(ctx, "ping", nil, &out); err != nil || !out.Pong {
		t.Fatalf("ping: %v %+v", err, out)
	}
	select {
	case n := <-events:
		if n != 7 {
			t.Fatalf("pong event n = %d", n)
		}
	case <-time.After(time.Second):
		t.Fatal("no pong event")
	}

	var apiErr *APIError
	if err := c.Request(ctx, "fail", nil, nil); !errors.As(err, &apiErr) || apiErr.Code != "BAD_ARGS" {
		t.Fatalf("fail reply = %v", err)
	}
}

func TestClientReportsLostMidwayForPendingRequest(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID int64  `json:"id"`
				Op string `json:"op"`
			}
			if json.Unmarshal(data, &req) != nil {
				return
			}
			if req.Op == "hello" {
				conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"protocol": 1}})
				continue
			}
			return
		}
	}))
	defer srv.Close()
	cfg, err := ParseConfig(srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	c := NewClient(cfg)
	statuses := make(chan Status, 8)
	c.OnStatus(func(s Status) { statuses <- s })
	c.Start()
	defer c.Close()
	waitFor(t, statuses, StateOpen)
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	err = c.Request(ctx, "tab.send", map[string]any{"taskId": "t1", "prompt": "hi"}, nil)
	var api *APIError
	if !errors.As(err, &api) || api.Code != "NOT_CONNECTED" || !api.Sent {
		t.Fatalf("lost request error = %#v, want NOT_CONNECTED with sent=true", err)
	}
}

func TestClientReconnectsAndSendsBearerSubprotocol(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	var (
		mu        sync.Mutex
		handshake int
		offered   []string
	)
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		handshake++
		n := handshake
		offered = append(offered, r.Header.Get("Sec-WebSocket-Protocol"))
		mu.Unlock()
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var req struct {
			ID int64  `json:"id"`
			Op string `json:"op"`
		}
		if json.Unmarshal(data, &req) != nil || req.Op != "hello" {
			return
		}
		conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"protocol": 1}})
		if n == 1 {
			conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
			return
		}
		<-release
	}))
	defer srv.Close()
	defer close(release)

	cfg, err := ParseConfig(srv.URL, "secret-token")
	if err != nil {
		t.Fatal(err)
	}
	c := NewClient(cfg)
	c.backoff = []time.Duration{10 * time.Millisecond}
	statuses := make(chan Status, 32)
	c.OnStatus(func(s Status) { statuses <- s })
	c.Start()
	defer c.Close()
	waitFor(t, statuses, StateOpen)
	if s := waitFor(t, statuses, StateRetrying); s.Failures < 1 {
		t.Fatalf("retrying failures = %d", s.Failures)
	}
	waitFor(t, statuses, StateOpen)

	mu.Lock()
	defer mu.Unlock()
	if handshake < 2 {
		t.Fatalf("handshakes = %d, want at least 2", handshake)
	}
	for _, h := range offered {
		if !strings.Contains(h, "rove.v1") || !strings.Contains(h, "rove.bearer.secret-token") {
			t.Fatalf("offered subprotocols %q", h)
		}
	}
}

func TestRetryNowSkipsBackoff(t *testing.T) {
	up := websocket.Upgrader{Subprotocols: []string{"rove.v1"}}
	var mu sync.Mutex
	handshake := 0
	release := make(chan struct{})
	served := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		mu.Lock()
		handshake++
		n := handshake
		mu.Unlock()
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var req struct {
				ID int64  `json:"id"`
				Op string `json:"op"`
			}
			if json.Unmarshal(data, &req) != nil || req.Op != "hello" {
				continue
			}
			conn.WriteJSON(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{"protocol": 1}})
			if n == 1 {
				conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
				return
			}
			if n == 2 {
				close(served)
			}
			<-release
			return
		}
	}))
	defer srv.Close()
	defer close(release)

	cfg, err := ParseConfig(srv.URL, "")
	if err != nil {
		t.Fatal(err)
	}
	c := NewClient(cfg)
	c.backoff = []time.Duration{5 * time.Second}
	statuses := make(chan Status, 16)
	c.OnStatus(func(s Status) { statuses <- s })
	c.Start()
	defer c.Close()
	waitFor(t, statuses, StateOpen)
	waitFor(t, statuses, StateRetrying)
	started := time.Now()
	c.RetryNow()
	select {
	case <-served:
		if elapsed := time.Since(started); elapsed > time.Second {
			t.Fatalf("RetryNow took %v, backoff was not skipped", elapsed)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("RetryNow did not reconnect")
	}
}
