package terminal

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/transfer"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func b64(s string) string {
	return base64.StdEncoding.EncodeToString([]byte(s))
}

func requireTerm(t *testing.T) {
	t.Helper()
	if err := myterm.Load(); err != nil {
		t.Skipf("terminal library unavailable: %v", err)
	}
}

func testApp(t *testing.T) *state.App {
	t.Helper()
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	app.Conn.Set(state.Conn{Status: state.Open})
	t.Cleanup(app.Close)
	return app
}

func testModel(t *testing.T, app *state.App, handler func(ctx context.Context, op string, args any, out any) error) (*manager, chan func()) {
	t.Helper()
	m := managerFor(app)
	m.request = handler
	posted := make(chan func(), 256)
	m.post = func(fn func()) { posted <- fn }
	return m, posted
}

func waitCond(t *testing.T, posted <-chan func(), cond func() bool, what string) {
	t.Helper()
	deadline := time.After(3 * time.Second)
	for {
		if cond() {
			return
		}
		select {
		case fn := <-posted:
			fn()
		case <-deadline:
			t.Fatalf("timed out waiting for %s", what)
		}
	}
}

func applyCond(p *pane, cond func() bool) func() bool {
	return func() bool {
		p.apply(p.snapshot())
		return cond()
	}
}

func recv[T any](t *testing.T, ch <-chan T, what string) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
		var zero T
		return zero
	}
}

func TestDeadTabDoesNotAttachOrRevive(t *testing.T) {
	app := testApp(t)
	var mu sync.Mutex
	var ops []string
	var readArgs map[string]any
	handler := func(_ context.Context, op string, args any, out any) error {
		mu.Lock()
		ops = append(ops, op)
		mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "main", Alive: new(false)},
			}
		case "output.read":
			if m, ok := args.(map[string]any); ok {
				mu.Lock()
				readArgs = m
				mu.Unlock()
			}
			*out.(*tailReply) = tailReply{Terminal: &tailTerminal{
				Tail: []string{"最后一行", "$ "},
				Exit: &tailExit{Code: new(3)},
			}}
		}
		return nil
	}
	_, done := testModel(t, app, handler)
	p := newPane(app, "dead", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool {
		return p.Phase.Peek() == PhaseEnded && len(p.Tail.Peek()) == 2 && p.Notice.Peek().Kind == NoticeExited
	}), "ended tab tail")
	if p.Term.Peek() != nil {
		t.Fatal("dead tab created a terminal")
	}
	if n := p.Notice.Peek(); n.Code != 3 {
		t.Fatalf("notice = %+v, want exited with code 3", n)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, op := range ops {
		if strings.HasPrefix(op, "term.attach") || op == "term.revive" || strings.HasPrefix(op, "tab.") {
			t.Fatalf("dead tab issued %q", op)
		}
	}
	if readArgs["tab"] != "tab-1" || readArgs["source"] != "terminal" || readArgs["taskId"] != "dead" {
		t.Fatalf("output.read args = %v", readArgs)
	}
}

func TestAliveTabAttachInputResetReconnectResizeExit(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	var ops []string
	attachCalls := 0
	var attachArgs []map[string]any
	inputCalls := make(chan map[string]any, 32)
	ackCalls := make(chan int, 64)
	resizeCalls := make(chan map[string]any, 8)
	colorsCalls := make(chan map[string]any, 8)
	detachCalls := make(chan string, 8)
	var failInput atomic.Bool
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		mu.Lock()
		ops = append(ops, op)
		mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "中文 tab", EngineName: "codex", Alive: new(true), EngineAlive: new(true)},
			}
		case "term.attach":
			mu.Lock()
			attachCalls++
			n := attachCalls
			copied := map[string]any{}
			for k, v := range am {
				copied[k] = v
			}
			attachArgs = append(attachArgs, copied)
			mu.Unlock()
			replay := b64("first 世界\r\n")
			if n > 1 {
				replay = b64("reconnected\r\n")
			}
			*out.(*attachReply) = attachReply{Stream: "t1::tab-1", Alive: true, Replay: replay, Cols: 80, Rows: 24}
		case "term.input":
			if failInput.Load() {
				return &bridge.APIError{Code: "UNCONFIRMED", Message: "maybe sent"}
			}
			select {
			case inputCalls <- am:
			default:
			}
		case "term.ack":
			if chars, ok := am["chars"].(int); ok {
				select {
				case ackCalls <- chars:
				default:
				}
			}
		case "term.resize":
			select {
			case resizeCalls <- am:
			default:
			}
		case "term.colors":
			select {
			case colorsCalls <- am:
			default:
			}
		case "term.detach":
			if stream, ok := am["stream"].(string); ok {
				select {
				case detachCalls <- stream:
				default:
				}
			}
		}
		return nil
	}
	m, done := testModel(t, app, handler)
	p := newPane(app, "t1", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "terminal created")
	a := p.currentActive()
	a.dock.Resize(80, 24)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseLive }), "live phase")
	term := p.Term.Peek()
	if term == nil {
		t.Fatal("terminal is nil")
	}
	if !strings.Contains(term.Text(), "first 世界") {
		t.Fatalf("terminal text = %q", term.Text())
	}
	mu.Lock()
	first := attachArgs[0]
	mu.Unlock()
	if first["taskId"] != "t1" || first["tabId"] != "tab-1" || first["cols"] != 80 || first["rows"] != 24 || first["acks"] != true {
		t.Fatalf("attach args = %v", first)
	}
	colors := recv(t, colorsCalls, "term.colors")
	if colors["stream"] != "t1::tab-1" || colors["foreground"] == "" || colors["background"] == "" {
		t.Fatalf("colors args = %v", colors)
	}

	reset := b64("second\r\n")
	a.dock.onReset("t1::tab-1", reset)
	if chars := recv(t, ackCalls, "ack after reset"); chars != len(reset) {
		t.Fatalf("reset ack = %d, want %d", chars, len(reset))
	}
	if text := term.Text(); !strings.Contains(text, "second") || strings.Contains(text, "first") {
		t.Fatalf("text after reset = %q", text)
	}

	data := b64("line 中文\r\n")
	a.dock.onData("t1::tab-1", data)
	if chars := recv(t, ackCalls, "ack after data"); chars != len(data) {
		t.Fatalf("data ack = %d, want %d", chars, len(data))
	}
	if !strings.Contains(term.Text(), "line 中文") {
		t.Fatalf("text after data = %q", term.Text())
	}

	a.dock.Write([]byte("echo 你好\r"))
	input := recv(t, inputCalls, "term.input")
	if input["stream"] != "t1::tab-1" || input["data"] != "echo 你好\r" || input["from"] == "" || input["seq"] == nil {
		t.Fatalf("input args = %v", input)
	}
	if _, again := input["again"]; again {
		t.Fatalf("first input carried again: %v", input)
	}

	failInput.Store(true)
	a.dock.Write([]byte("kept"))
	waitCond(t, done, applyCond(p, func() bool { return p.Held.Peek().Text == "kept" }), "held keys")
	failInput.Store(false)
	p.HeldSend()
	input = recv(t, inputCalls, "held input resend")
	if input["data"] != "kept" {
		t.Fatalf("held resend = %v", input)
	}
	if p.Held.Peek().Text != "" {
		t.Fatalf("held text stayed: %q", p.Held.Peek().Text)
	}

	m.onDisconnect()
	m.onOpen()
	waitCond(t, done, applyCond(p, func() bool {
		mu.Lock()
		n := attachCalls
		mu.Unlock()
		return p.Phase.Peek() == PhaseLive && n == 2 && strings.Contains(term.Text(), "reconnected")
	}), "reattach after reconnect")
	if strings.Contains(term.Text(), "second") {
		t.Fatalf("reconnect replay kept old screen: %q", term.Text())
	}
	mu.Lock()
	second := attachArgs[1]
	mu.Unlock()
	if second["acks"] != true || second["cols"] != 80 || second["rows"] != 24 {
		t.Fatalf("reattach args = %v", second)
	}

	a.dock.Resize(100, 30)
	resize := recv(t, resizeCalls, "term.resize")
	if resize["stream"] != "t1::tab-1" || resize["cols"] != 100 || resize["rows"] != 30 {
		t.Fatalf("resize args = %v", resize)
	}
	mu.Lock()
	attached := attachCalls
	mu.Unlock()
	if attached != 2 {
		t.Fatalf("resize reattached: %d attach calls", attached)
	}
	a.dock.onSize("t1::tab-1", 100, 30)
	if cols, rows := term.Size(); cols != 100 || rows != 30 {
		t.Fatalf("terminal size = %dx%d, want 100x30", cols, rows)
	}

	code := 7
	a.dock.onExit("t1::tab-1", &code)
	waitCond(t, done, applyCond(p, func() bool {
		n := p.Notice.Peek()
		return p.Phase.Peek() == PhaseEnded && n.Kind == NoticeExited && n.Code == 7
	}), "exit notice")
	if p.Term.Peek() != term || !strings.Contains(term.Text(), "reconnected") {
		t.Fatalf("exit dropped terminal screen")
	}

	p.close()
	if stream := recv(t, detachCalls, "term.detach"); stream != "t1::tab-1" {
		t.Fatalf("detach stream = %q", stream)
	}
	mu.Lock()
	for _, op := range ops {
		if op == "term.revive" || strings.HasPrefix(op, "tab.") {
			mu.Unlock()
			t.Fatalf("unexpected op %q", op)
		}
	}
	mu.Unlock()
}

func TestReplaySuppressesTerminalReplies(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	inputCalls := make(chan map[string]any, 16)
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Alive: new(true)},
			}
		case "term.attach":
			*out.(*attachReply) = attachReply{
				Stream: "t1::tab-1",
				Alive:  true,
				Replay: b64("hello\r\n\x1b[c\x1b[6n"),
				Cols:   80,
				Rows:   24,
			}
		case "term.input":
			select {
			case inputCalls <- am:
			default:
			}
		}
		return nil
	}
	_, done := testModel(t, app, handler)
	p := newPane(app, "t1", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "terminal created")
	a := p.currentActive()
	a.dock.Resize(80, 24)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseLive }), "live phase")
	a.dock.onData("t1::tab-1", b64("\x1b[6n"))
	input := recv(t, inputCalls, "live cursor report")
	data, _ := input["data"].(string)
	if !strings.HasPrefix(data, "\x1b[") || !strings.HasSuffix(data, "R") || strings.ContainsAny(data, "cu") {
		t.Fatalf("first forwarded input = %q, want only the live cursor report", data)
	}
	p.close()
}

func TestTabSwitchDetachesOldStream(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	detachCalls := make(chan string, 8)
	attachCalls := make(chan string, 8)
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "one", Alive: new(true)},
				{ID: "tab-2", Kind: "shell", Title: "two", Alive: new(true)},
			}
		case "term.attach":
			tab, _ := am["tabId"].(string)
			select {
			case attachCalls <- tab:
			default:
			}
			*out.(*attachReply) = attachReply{Stream: "t1::" + tab, Alive: true, Replay: b64(tab + "\r\n"), Cols: 80, Rows: 24}
		case "term.detach":
			if stream, ok := am["stream"].(string); ok {
				select {
				case detachCalls <- stream:
				default:
				}
			}
		}
		return nil
	}
	_, done := testModel(t, app, handler)
	first := newPane(app, "t1", "tab-1", "", nil)
	first.s.refresh(false)
	waitCond(t, done, applyCond(first, func() bool { return first.currentActive() != nil }), "tab-1 created")
	first.currentActive().dock.Resize(80, 24)
	if tab := recv(t, attachCalls, "attach tab-1"); tab != "tab-1" {
		t.Fatalf("attached %q", tab)
	}
	waitCond(t, done, applyCond(first, func() bool { return first.Phase.Peek() == PhaseLive }), "tab-1 live")
	firstTerm := first.Term.Peek()
	first.close()
	if stream := recv(t, detachCalls, "detach tab-1"); stream != "t1::tab-1" {
		t.Fatalf("detach stream = %q", stream)
	}
	second := newPane(app, "t1", "tab-2", "", nil)
	second.s.refresh(false)
	waitCond(t, done, applyCond(second, func() bool { return second.currentActive() != nil }), "tab-2 created")
	second.currentActive().dock.Resize(80, 24)
	if tab := recv(t, attachCalls, "attach tab-2"); tab != "tab-2" {
		t.Fatalf("attached %q", tab)
	}
	waitCond(t, done, applyCond(second, func() bool { return second.Phase.Peek() == PhaseLive }), "tab-2 live")
	if term := second.Term.Peek(); term == firstTerm || !strings.Contains(term.Text(), "tab-2") {
		t.Fatalf("tab-2 terminal = %v", term)
	}
	second.close()
	if stream := recv(t, detachCalls, "detach tab-2"); stream != "t1::tab-2" {
		t.Fatalf("detach stream = %q", stream)
	}
}

func TestTwoPanesRunIndependently(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	attachCalls := make(chan string, 8)
	detachCalls := make(chan string, 8)
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			task, _ := am["taskId"].(string)
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: task, Alive: new(true)},
			}
		case "term.attach":
			task, _ := am["taskId"].(string)
			stream := task + "::tab-1"
			select {
			case attachCalls <- stream:
			default:
			}
			*out.(*attachReply) = attachReply{Stream: stream, Alive: true, Replay: b64(task + "\r\n"), Cols: 80, Rows: 24}
		case "term.detach":
			if stream, ok := am["stream"].(string); ok {
				select {
				case detachCalls <- stream:
				default:
				}
			}
		}
		return nil
	}
	m, done := testModel(t, app, handler)
	pa := newPane(app, "task-a", "tab-1", "", nil)
	pb := newPane(app, "task-b", "tab-1", "", nil)
	pa.s.refresh(false)
	pb.s.refresh(false)
	waitCond(t, done, func() bool {
		pa.apply(pa.snapshot())
		pb.apply(pb.snapshot())
		return pa.currentActive() != nil && pb.currentActive() != nil
	}, "two terminals created")
	pa.currentActive().dock.Resize(80, 24)
	pb.currentActive().dock.Resize(80, 24)
	waitCond(t, done, func() bool {
		pa.apply(pa.snapshot())
		pb.apply(pb.snapshot())
		return pa.Phase.Peek() == PhaseLive && pb.Phase.Peek() == PhaseLive
	}, "two live terminals")
	got := map[string]bool{}
	got[recv(t, attachCalls, "attach a")] = true
	got[recv(t, attachCalls, "attach b")] = true
	if !got["task-a::tab-1"] || !got["task-b::tab-1"] {
		t.Fatalf("attach streams = %v", got)
	}
	if !strings.Contains(pa.Term.Peek().Text(), "task-a") || !strings.Contains(pb.Term.Peek().Text(), "task-b") {
		t.Fatalf("screens crossed: a=%q b=%q", pa.Term.Peek().Text(), pb.Term.Peek().Text())
	}
	pa.close()
	if stream := recv(t, detachCalls, "detach a"); stream != "task-a::tab-1" {
		t.Fatalf("detach a stream = %q", stream)
	}
	if m.pane("task-a", "tab-1", "") != nil {
		t.Fatal("closed pane stayed in manager")
	}
	if pb.Phase.Peek() != PhaseLive || m.pane("task-b", "tab-1", "") != pb {
		t.Fatal("closing one pane disrupted the other")
	}
	pb.close()
	if stream := recv(t, detachCalls, "detach b"); stream != "task-b::tab-1" {
		t.Fatalf("detach b stream = %q", stream)
	}
}

func TestSplitLeafParksAndWakes(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	attachCalls := 0
	detachCalls := make(chan string, 8)
	split := &SplitView{
		ActiveLeafID: "leaf-2",
		Root: SplitNode{Kind: "group", Orientation: "row", Children: []SplitNode{
			{Kind: "leaf", ID: "leaf-1", Own: true},
			{Kind: "leaf", ID: "leaf-2"},
		}},
	}
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		mu.Lock()
		defer mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Alive: new(true), EngineAlive: new(true), Split: split},
			}
		case "term.attach":
			attachCalls++
			if am["leafId"] != "leaf-2" {
				t.Errorf("leafId = %v, want leaf-2", am["leafId"])
			}
			*out.(*attachReply) = attachReply{Stream: "t1::tab-1::leaf-2", Alive: true, Replay: b64("leaf2\r\n"), Cols: 80, Rows: 24}
		case "term.detach":
			if s, ok := am["stream"].(string); ok {
				detachCalls <- s
			}
		}
		return nil
	}
	m, done := testModel(t, app, handler)
	p := newPane(app, "t1", "tab-1", "leaf-2", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "leaf-2 created")
	p.currentActive().dock.Resize(80, 24)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseLive }), "leaf-2 live")
	term := p.Term.Peek()
	p.park()
	if stream := recv(t, detachCalls, "park detach"); stream != "t1::tab-1::leaf-2" {
		t.Fatalf("detach = %q", stream)
	}
	if !p.parked {
		t.Fatal("pane not parked")
	}
	p.currentActive().dock.onData("t1::tab-1::leaf-2", b64("stray while parked\r\n"))
	d := p.currentActive().dock
	d.mu.Lock()
	if len(d.pending) != 0 || d.overflow {
		d.mu.Unlock()
		t.Fatalf("parked dock buffered frames: pending=%d overflow=%v", len(d.pending), d.overflow)
	}
	d.mu.Unlock()
	p2 := acquirePane(m, app, "t1", "tab-1", "leaf-2", nil)
	if p2 != p || p2.parked {
		t.Fatal("parked pane not reused")
	}
	p2.apply(p2.snapshot())
	waitCond(t, done, applyCond(p2, func() bool {
		mu.Lock()
		n := attachCalls
		mu.Unlock()
		return n == 2 && p2.Phase.Peek() == PhaseLive
	}), "leaf-2 reattached")
	if p2.Term.Peek() != term || !strings.Contains(term.Text(), "leaf2") {
		t.Fatalf("terminal not reused: %q", term.Text())
	}
	p2.close()
	if stream := recv(t, detachCalls, "close detach"); stream != "t1::tab-1::leaf-2" {
		t.Fatalf("detach = %q", stream)
	}
}

func TestPendingOverflowReattaches(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	attachCalls := 0
	var started atomic.Bool
	release := make(chan struct{})
	m, done := testModel(t, app, nil)
	handler := func(_ context.Context, op string, args any, out any) error {
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{{ID: "tab-1", Kind: "shell", Alive: new(true)}}
		case "term.attach":
			mu.Lock()
			attachCalls++
			n := attachCalls
			mu.Unlock()
			if n == 1 {
				started.Store(true)
				select {
				case done <- func() {}:
				default:
				}
				<-release
				*out.(*attachReply) = attachReply{Stream: "t1::tab-1", Alive: true, Replay: b64("first\r\n"), Cols: 80, Rows: 24}
				return nil
			}
			*out.(*attachReply) = attachReply{Stream: "t1::tab-1", Alive: true, Replay: b64("second\r\n"), Cols: 80, Rows: 24}
		}
		return nil
	}
	m.request = handler
	p := newPane(app, "t1", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "terminal created")
	a := p.currentActive()
	a.dock.Resize(80, 24)
	waitCond(t, done, func() bool { return started.Load() }, "first attach started")
	for i := 0; i < pendingMax+10; i++ {
		a.dock.onData("t1::tab-1", b64("x"))
	}
	close(release)
	waitCond(t, done, applyCond(p, func() bool {
		mu.Lock()
		n := attachCalls
		mu.Unlock()
		return n == 2 && p.Phase.Peek() == PhaseLive
	}), "reattach after pending overflow")
	term := p.Term.Peek()
	if term == nil || !strings.Contains(term.Text(), "second") {
		t.Fatalf("screen after overflow reattach = %q", term.Text())
	}
	p.close()
}

func TestDropAndClipboardImageUpload(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	uploads := make(chan uploadItem, 4)
	inputs := make(chan string, 8)
	var uploadN int
	m, done := testModel(t, app, nil)
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{{ID: "tab-1", Kind: "engine", Alive: new(true)}}
		case "term.attach":
			*out.(*attachReply) = attachReply{Stream: "t1::tab-1", Alive: true, Replay: b64("$ "), Cols: 80, Rows: 24}
		case "term.input":
			if data, ok := am["data"].(string); ok {
				select {
				case inputs <- data:
				default:
				}
				select {
				case done <- func() {}:
				default:
				}
			}
		case "attachment.put":
			raw, _ := am["data"].(string)
			decoded, _ := base64.StdEncoding.DecodeString(raw)
			mime, _ := am["mime"].(string)
			name, _ := am["name"].(string)
			select {
			case uploads <- uploadItem{name: name, mime: mime, data: decoded}:
			default:
			}
			mu.Lock()
			uploadN++
			n := uploadN
			mu.Unlock()
			out.(*uploadReply).Path = "/tmp/attach-" + string(rune('a'+n-1)) + "-" + name
		}
		return nil
	}
	m.request = handler
	p := newPane(app, "t1", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "terminal created")
	p.currentActive().dock.Resize(80, 24)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseLive }), "live")
	dir := t.TempDir()
	file := filepath.Join(dir, "hello.txt")
	if err := os.WriteFile(file, []byte("hi file"), 0o600); err != nil {
		t.Fatal(err)
	}
	if !p.onDrop([]string{file}) {
		t.Fatal("onDrop did not take the files")
	}
	up := recv(t, uploads, "file upload")
	if up.name != "hello.txt" || string(up.data) != "hi file" {
		t.Fatalf("upload = %+v", up)
	}
	var in string
	gotIn := false
	collectIn := func() {
		select {
		case in = <-inputs:
			gotIn = true
		default:
		}
	}
	waitCond(t, done, func() bool { collectIn(); return gotIn }, "pasted path")
	if !strings.Contains(in, "/tmp/attach-a-hello.txt") {
		t.Fatalf("pasted input = %q", in)
	}
	png := []byte("png-bytes")
	data := transfer.New(transfer.NewItem(transfer.Bytes(transfer.PNG, png)))
	if !p.onPaste(data) {
		t.Fatal("onPaste did not take the image")
	}
	up = recv(t, uploads, "image upload")
	if up.name != "clipboard.png" || up.mime != "image/png" || string(up.data) != "png-bytes" {
		t.Fatalf("image upload = %+v", up)
	}
	gotIn = false
	waitCond(t, done, func() bool { collectIn(); return gotIn }, "pasted image path")
	if !strings.Contains(in, "/tmp/attach-b-clipboard.png") {
		t.Fatalf("pasted image input = %q", in)
	}
	p.close()
}

func TestParkedLimitDisposesOldest(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	detachCalls := make(chan string, 16)
	handler := func(_ context.Context, op string, args any, out any) error {
		am, _ := args.(map[string]any)
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{{ID: "tab-1", Kind: "shell", Alive: new(true)}}
		case "term.attach":
			task, _ := am["taskId"].(string)
			*out.(*attachReply) = attachReply{Stream: task + "::tab-1", Alive: true, Replay: b64(task + "\r\n"), Cols: 80, Rows: 24}
		case "term.detach":
			if s, ok := am["stream"].(string); ok {
				detachCalls <- s
			}
		}
		return nil
	}
	m, done := testModel(t, app, handler)
	saved := parkedMax
	parkedMax = 2
	t.Cleanup(func() { parkedMax = saved })
	var panes []*pane
	for _, task := range []string{"a", "b", "c"} {
		p := newPane(app, task, "tab-1", "", nil)
		p.s.refresh(false)
		panes = append(panes, p)
	}
	waitCond(t, done, func() bool {
		for _, p := range panes {
			p.apply(p.snapshot())
			if p.currentActive() == nil {
				return false
			}
		}
		return true
	}, "three terminals created")
	for _, p := range panes {
		p.currentActive().dock.Resize(80, 24)
	}
	waitCond(t, done, func() bool {
		for _, p := range panes {
			p.apply(p.snapshot())
			if p.Phase.Peek() != PhaseLive {
				return false
			}
		}
		return true
	}, "three live")
	for _, p := range panes {
		p.park()
		recv(t, detachCalls, "park detach")
	}
	if !panes[0].closed {
		t.Fatal("oldest parked pane was not disposed")
	}
	if panes[1].closed || panes[2].closed {
		t.Fatal("newer parked panes were disposed")
	}
	m.disposeParked(panes[1])
	m.disposeParked(panes[2])
}

func TestSplitLeafExitClosesLeafOnly(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	attachCalls := 0
	closeOps := make(chan map[string]any, 2)
	split := &SplitView{
		ActiveLeafID: "leaf-2",
		Root: SplitNode{Kind: "group", Orientation: "row", Children: []SplitNode{
			{Kind: "leaf", ID: "leaf-1", Own: true},
			{Kind: "leaf", ID: "leaf-2"},
		}},
	}
	handler := func(_ context.Context, op string, args any, out any) error {
		mu.Lock()
		defer mu.Unlock()
		switch op {
		case "task.tabs":
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Alive: new(true), EngineAlive: new(true), Split: split},
			}
		case "term.attach":
			attachCalls++
			*out.(*attachReply) = attachReply{Stream: "t1::tab-1::leaf-2", Alive: true, Replay: b64("leaf2\r\n"), Cols: 80, Rows: 24}
		case "tab.split":
			if am, ok := args.(map[string]any); ok {
				closeOps <- am
			}
		}
		return nil
	}
	_, done := testModel(t, app, handler)
	p := newPane(app, "t1", "tab-1", "leaf-2", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.currentActive() != nil }), "leaf-2 created")
	p.currentActive().dock.Resize(80, 24)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseLive }), "leaf-2 live")
	p.currentActive().dock.onExit("t1::tab-1::leaf-2", new(int))
	waitCond(t, done, applyCond(p, func() bool { return p.exited && p.Phase.Peek() == PhaseEnded }), "leaf-2 ended")
	got := recv(t, closeOps, "close leaf op")
	if got["action"] != "close" || got["leafId"] != "leaf-2" || got["tabId"] != "tab-1" {
		t.Fatalf("close op = %v", got)
	}
	if tab, ok := p.s.find("tab-1"); !ok || !tabAliveState(tab) {
		t.Fatalf("tab marked dead after leaf exit: %+v", tab)
	}
	p.apply(p.snapshot())
	mu.Lock()
	n := attachCalls
	mu.Unlock()
	if n != 1 {
		t.Fatalf("exited leaf reattached: attach calls %d", n)
	}
	p.close()
}

func tabAliveState(tab Tab) bool {
	return tab.Alive == nil || *tab.Alive
}

func TestReopenRevivesDeadTab(t *testing.T) {
	requireTerm(t)
	app := testApp(t)
	var mu sync.Mutex
	var ops []string
	var alive atomic.Bool
	handler := func(_ context.Context, op string, args any, out any) error {
		mu.Lock()
		ops = append(ops, op)
		mu.Unlock()
		switch op {
		case "task.tabs":
			a := alive.Load()
			out.(*tabsReply).Tabs = []TabRow{
				{ID: "tab-1", Kind: "engine", Title: "main", Alive: &a, EngineAlive: &a},
			}
		case "output.read":
			*out.(*tailReply) = tailReply{Terminal: &tailTerminal{Tail: []string{"old tail"}}}
		case "term.revive":
			alive.Store(true)
		case "term.attach":
			*out.(*attachReply) = attachReply{Stream: "dead::tab-1", Alive: true, Replay: b64("revived\r\n"), Cols: 80, Rows: 24}
		}
		return nil
	}
	_, done := testModel(t, app, handler)
	p := newPane(app, "dead", "tab-1", "", nil)
	p.s.refresh(false)
	waitCond(t, done, applyCond(p, func() bool { return p.Phase.Peek() == PhaseEnded }), "dead tab")
	p.Reopen()
	waitCond(t, done, applyCond(p, func() bool {
		if a := p.currentActive(); a != nil && !a.dock.isAttachedAlive() && !a.dock.isAttaching() {
			a.dock.Resize(80, 24)
		}
		return p.Phase.Peek() == PhaseLive && p.Term.Peek() != nil
	}), "reopened tab live")
	if !strings.Contains(p.Term.Peek().Text(), "revived") {
		t.Fatalf("terminal text = %q", p.Term.Peek().Text())
	}
	if p.Reopening.Peek() {
		t.Fatal("Reopening still set")
	}
	mu.Lock()
	revived := false
	for _, op := range ops {
		if op == "term.revive" {
			revived = true
		}
	}
	mu.Unlock()
	if !revived {
		t.Fatalf("term.revive not requested: %v", ops)
	}
}
