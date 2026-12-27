package chat

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"sync"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

const (
	scrReadEvery = 80 * time.Millisecond
	scrHold      = 1500 * time.Millisecond
)

// scrView is what one read of the engine's screen puts in the chat.
type scrView struct {
	scrScreen
	Settling bool   `json:"settling,omitempty"`
	Protocol string `json:"protocol,omitempty"`
	key      string
}

func (v scrView) live() bool {
	if v.Working || v.Menu != nil || v.Settling {
		return true
	}
	for _, b := range v.Blocks {
		if b.Kind == "user" && b.Queued {
			return true
		}
	}
	return false
}

// scrLive is a session's screen state; only the UI thread touches it.
type scrLive struct {
	view  *ui.Signal[scrView]
	entry *Entry
	watch *scrWatch
}

func (s *session) screenView() (scrView, bool) {
	if s == nil || s.live != nil || s.screen.view == nil {
		return scrView{}, false
	}
	v := s.screen.view.Peek()
	return v, v.live() || v.Error != ""
}

// screenWatch reads the engine's terminal while the chat is shown.
func (m *Model) screenWatch(taskID, tabID string) (stop func()) {
	s := m.sessionFor(taskID, tabID)
	if s == nil {
		return func() {}
	}
	if s.screen.view == nil {
		s.screen.view = ui.NewSignalFunc(scrView{}, func(a, b scrView) bool { return a.key == b.key })
		s.screen.entry = newEntry("live:screen", "live-screen")
	}
	protocol := ""
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == taskID && t.Engine != nil {
			protocol = t.Engine.Protocol
			if protocol == "" {
				protocol = t.Engine.ID
			}
		}
	}
	w := &scrWatch{app: m.app, task: taskID, tab: tabID, protocol: protocol, dirty: make(chan struct{}, 1), done: make(chan struct{})}
	w.changed = func(v scrView) {
		if s.screen.watch != w {
			return
		}
		s.screen.view.Set(v)
		feature.SetScreenMode(taskID, tabID, v.Mode)
		m.syncEntries(s)
		m.publish(s)
	}
	s.screen.watch = w
	w.offTabs = m.app.Client.On("tabs", func(json.RawMessage) { go w.start() })
	go w.loop()
	go w.start()
	return func() {
		w.stop()
		if s.screen.watch == w {
			s.screen.watch = nil
			s.screen.view.Set(scrView{})
			m.syncEntries(s)
			m.publish(s)
		}
	}
}

// scrPipe is a terminal with no program: replies to the session's queries are
// dropped, the real terminal answers those.
type scrPipe struct {
	once   sync.Once
	closed chan struct{}
}

func (p *scrPipe) Read([]byte) (int, error)    { <-p.closed; return 0, io.EOF }
func (p *scrPipe) Write(b []byte) (int, error) { return len(b), nil }
func (p *scrPipe) Close() error                { p.once.Do(func() { close(p.closed) }); return nil }

type scrWatch struct {
	app            *state.App
	task, protocol string
	changed        func(scrView)
	dirty, done    chan struct{}
	offTabs        func()

	mu              sync.Mutex
	tab             string
	parse           func([]scrRow) scrScreen
	proto           string
	starting        bool
	client          *bridge.Client
	term            *myterm.Terminal
	stream          string
	live, drawn     bool
	queued          []func()
	offEvent        func()
	stopped         bool
	sending         bool
	until, ended    time.Time
	said, lastShown string
}

// start attaches once the session has a live engine tab the parsers know.
// A tab that is not alive is never attached: that could start its engine.
func (w *scrWatch) start() {
	w.mu.Lock()
	if w.stopped || w.starting || w.client != nil {
		w.mu.Unlock()
		return
	}
	w.starting = true
	want := w.tab
	w.mu.Unlock()
	defer func() {
		w.mu.Lock()
		w.starting = false
		w.mu.Unlock()
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var tabs bridge.TabsReply
	if w.app.Client.Request(ctx, "task.tabs", map[string]any{"taskId": w.task}, &tabs) != nil {
		return
	}
	tab, protocol := "", w.protocol
	for _, t := range tabs.Tabs {
		if t.Kind == "engine" && (want == "" || t.ID == want) {
			if t.EngineAlive != nil && *t.EngineAlive {
				tab = t.ID
				if t.EngineProtocol != "" {
					protocol = t.EngineProtocol
				}
			}
			break
		}
	}
	parse := scrParsers[protocol]
	if tab == "" || parse == nil {
		return
	}
	term, err := myterm.New(myterm.Options{Conn: &scrPipe{closed: make(chan struct{})}, Scrollback: -1})
	if err != nil {
		log.Printf("[rove-native] screen chat: %v", err)
		return
	}
	client := w.app.Client.Sibling()

	w.mu.Lock()
	if w.stopped {
		w.mu.Unlock()
		_ = term.Close()
		return
	}
	w.tab, w.term, w.client = tab, term, client
	w.parse, w.proto = parse, protocol
	w.offEvent = w.app.Client.On("engine.event", w.heard)
	w.mu.Unlock()

	type event struct {
		Stream string `json:"stream"`
		Data   string `json:"data"`
		Replay string `json:"replay"`
		Cols   int    `json:"cols"`
		Rows   int    `json:"rows"`
	}
	on := func(name string, apply func(event)) {
		client.On(name, func(raw json.RawMessage) {
			var e event
			if json.Unmarshal(raw, &e) != nil {
				return
			}
			w.mu.Lock()
			defer w.mu.Unlock()
			run := func() {
				if e.Stream == w.stream && !w.stopped {
					apply(e)
					w.poke()
				}
			}
			if w.live {
				run()
			} else {
				w.queued = append(w.queued, run)
			}
		})
	}
	on("term.data", func(e event) { w.feed("", e.Data) })
	on("term.reset", func(e event) { w.feed("\x1bc", e.Replay) })
	on("term.size", func(e event) {
		if e.Cols > 0 && e.Rows > 0 {
			term.Resize(e.Cols, e.Rows)
		}
	})
	on("term.exit", func(event) { go w.drop(client) })
	client.OnOpen(func() { go w.attach(client, tab) })
	client.Start()
}

// drop forgets an exited engine; the next "tabs" event attaches its successor.
func (w *scrWatch) drop(client *bridge.Client) {
	w.mu.Lock()
	if w.stopped || w.client != client {
		w.mu.Unlock()
		return
	}
	term, offEvent := w.term, w.offEvent
	w.client, w.term, w.offEvent = nil, nil, nil
	w.stream, w.live, w.drawn, w.queued, w.lastShown = "", false, false, nil, ""
	w.mu.Unlock()
	w.app.Post(func() { w.changed(scrView{}) })
	offEvent()
	client.Close()
	_ = term.Close()
}

// feed and attach's callbacks run with w.mu held.
func (w *scrWatch) feed(head, b64 string) {
	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return
	}
	w.term.Feed(append([]byte(head), raw...))
	w.drawn = true
}

func (w *scrWatch) attach(client *bridge.Client, tab string) {
	w.mu.Lock()
	w.live, w.queued, w.stream = false, nil, ""
	w.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var res struct {
		Stream string `json:"stream"`
		Alive  bool   `json:"alive"`
		Replay string `json:"replay"`
		Cols   int    `json:"cols"`
		Rows   int    `json:"rows"`
	}
	err := client.Request(ctx, "term.attach", map[string]any{"taskId": w.task, "tabId": tab}, &res)
	w.mu.Lock()
	defer w.mu.Unlock()
	if err != nil || !res.Alive || w.stopped {
		return
	}
	w.stream = res.Stream
	if res.Cols > 0 && res.Rows > 0 {
		w.term.Resize(res.Cols, res.Rows)
	}
	w.feed("\x1bc", res.Replay)
	w.live = true
	for _, run := range w.queued {
		run()
	}
	w.queued = nil
	w.poke()
}

func (w *scrWatch) poke() {
	select {
	case w.dirty <- struct{}{}:
	default:
	}
}

// heard notes a turn's end, so the screen's last repaints don't count as work.
func (w *scrWatch) heard(raw json.RawMessage) {
	var e struct {
		TaskID string `json:"taskId"`
		TabID  string `json:"tabId"`
		Kind   string `json:"kind"`
	}
	if json.Unmarshal(raw, &e) != nil {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if e.TaskID != w.task || (e.TabID != "" && e.TabID != w.tab) {
		return
	}
	switch e.Kind {
	case "turn-complete", "turn-failed", "turn-interrupted":
		w.ended = time.Now()
	case "turn-start":
		w.ended = time.Time{}
	}
	w.poke()
}

// loop blocks until the screen changes, so a quiet session costs nothing.
func (w *scrWatch) loop() {
	var settle <-chan time.Time
	var replied []scrBlock
	for {
		select {
		case <-w.done:
			return
		case <-w.dirty:
			select {
			case <-w.done:
				return
			case <-time.After(scrReadEvery):
			}
		case <-settle:
		}
		w.mu.Lock()
		if w.stopped || !w.drawn || w.term == nil {
			w.mu.Unlock()
			continue
		}
		cols, rows := w.term.Size()
		parsed := w.parse(scrRows(w.term.Snapshot(), cols, rows))
		now := time.Now()
		words, _ := json.Marshal(parsed.Blocks)
		if !w.ended.IsZero() && parsed.Working && now.Sub(w.ended) > scrHold {
			w.ended = time.Time{}
		}
		if w.said != "" && w.said != string(words) {
			w.until = now.Add(scrHold)
		}
		w.said = string(words)
		quiet := !now.Before(w.until)
		working := parsed.Working || (w.ended.IsZero() && !quiet)
		settling := !parsed.Working && !w.ended.IsZero() && !quiet
		waiting := !parsed.Working && (working || settling)
		settle = nil
		if waiting {
			settle = time.After(scrHold)
		}
		if !waiting || len(parsed.Blocks) > 0 {
			replied = parsed.Blocks
		}
		view := scrView{scrScreen: parsed, Settling: settling, Protocol: w.proto}
		view.Working, view.Blocks = working, replied
		key, _ := json.Marshal(view)
		view.key = string(key)
		changed := view.key != w.lastShown
		w.lastShown = view.key
		w.mu.Unlock()
		if changed {
			w.app.Post(func() { w.changed(view) })
		}
	}
}

func (w *scrWatch) stop() {
	w.mu.Lock()
	if w.stopped {
		w.mu.Unlock()
		return
	}
	w.stopped = true
	close(w.done)
	client, term, offEvent := w.client, w.term, w.offEvent
	w.mu.Unlock()
	w.offTabs()
	if offEvent != nil {
		offEvent()
	}
	if client != nil {
		client.Close()
	}
	if term != nil {
		_ = term.Close()
	}
}

// send writes a menu answer to the session: once, only from a click.
func (w *scrWatch) send(keys string, failed func(error)) {
	w.mu.Lock()
	client, stream := w.client, w.stream
	if client == nil || stream == "" || w.sending || w.stopped {
		w.mu.Unlock()
		return
	}
	w.sending = true
	w.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := client.Request(ctx, "term.input", map[string]any{"stream": stream, "data": keys}, nil)
		w.mu.Lock()
		w.sending = false
		w.mu.Unlock()
		if err != nil {
			w.app.Post(func() { failed(err) })
		}
	}()
}
