package bridge

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

var ErrNotConnected = &APIError{Code: "NOT_CONNECTED", Message: "bridge is not connected"}

var ErrLostMidway = &APIError{Code: "NOT_CONNECTED", Message: "bridge closed the connection before replying", Sent: true}

const (
	writeTimeout  = 10 * time.Second
	connectTimout = 10 * time.Second
)

type State int

const (
	StateConnecting State = iota
	StateOpen
	StateRetrying
	StateSignedOut
)

type Status struct {
	State    State
	Failures int
	Hello    *Hello
}

type pendingCall struct {
	ch       chan envelope
	progress func(json.RawMessage)
}

type Client struct {
	url       string
	token     *atomic.Pointer[string]
	userAgent string
	backoff   []time.Duration

	mu          sync.Mutex
	conn        *websocket.Conn
	writeMu     sync.Mutex
	nextID      int64
	pending     map[int64]*pendingCall
	events      map[string]map[int]func(json.RawMessage)
	nextHook    int
	openHooks   []func()
	statusHooks []func(Status)
	status      Status
	closed      bool
	done        chan struct{}
	retry       chan struct{}
}

func NewClient(cfg Config) *Client {
	token := &atomic.Pointer[string]{}
	token.Store(&cfg.Token)
	return &Client{
		url:       cfg.URL,
		token:     token,
		userAgent: "RoveNative/0.1",
		backoff: []time.Duration{
			500 * time.Millisecond, time.Second, 2 * time.Second,
			4 * time.Second, 8 * time.Second, 15 * time.Second,
		},
		pending: map[int64]*pendingCall{},
		events:  map[string]map[int]func(json.RawMessage){},
		status:  Status{State: StateConnecting},
		done:    make(chan struct{}),
		retry:   make(chan struct{}, 1),
	}
}

// Sibling is a second connection to the same bridge: what it attaches and
// detaches leaves this one's terminal streams alone.
func (c *Client) Sibling() *Client {
	sibling := NewClient(Config{URL: c.url})
	sibling.token = c.token
	return sibling
}

func (c *Client) SetToken(token string) {
	c.token.Store(&token)
}

func (c *Client) RetryNow() {
	c.mu.Lock()
	retrying := c.status.State == StateRetrying && !c.closed
	c.mu.Unlock()
	if !retrying {
		return
	}
	select {
	case c.retry <- struct{}{}:
	default:
	}
}

func (c *Client) Reconnect() {
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		c.RetryNow()
		return
	}
	conn.Close()
}

func (c *Client) Start() {
	go c.run()
}

func (c *Client) Close() {
	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return
	}
	c.closed = true
	conn := c.conn
	c.conn = nil
	pending := c.pending
	c.pending = map[int64]*pendingCall{}
	close(c.done)
	c.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
	for _, p := range pending {
		p.ch <- envelope{Error: ErrLostMidway}
	}
}

func (c *Client) On(event string, fn func(json.RawMessage)) func() {
	c.mu.Lock()
	c.nextHook++
	id := c.nextHook
	set := c.events[event]
	if set == nil {
		set = map[int]func(json.RawMessage){}
		c.events[event] = set
	}
	set[id] = fn
	c.mu.Unlock()
	return func() {
		c.mu.Lock()
		delete(set, id)
		c.mu.Unlock()
	}
}

func (c *Client) OnOpen(fn func()) {
	c.mu.Lock()
	c.openHooks = append(c.openHooks, fn)
	open := c.status.State == StateOpen
	c.mu.Unlock()
	if open {
		fn()
	}
}

func (c *Client) OnStatus(fn func(Status)) {
	c.mu.Lock()
	c.statusHooks = append(c.statusHooks, fn)
	cur := c.status
	c.mu.Unlock()
	fn(cur)
}

func (c *Client) Request(ctx context.Context, op string, args any, out any) error {
	return c.RequestProgress(ctx, op, args, out, nil)
}

func requestArgs(args any) (any, error) {
	raw, err := json.Marshal(args)
	if err != nil || string(raw) == "null" {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

// RequestProgress is Request with the op.progress events of this request
// delivered to progress as they arrive on the read goroutine. Events of
// other requests are not passed here.
func (c *Client) RequestProgress(ctx context.Context, op string, args any, out any, progress func(json.RawMessage)) error {
	args, err := requestArgs(args)
	if err != nil {
		return err
	}
	c.mu.Lock()
	if c.conn == nil || c.closed {
		c.mu.Unlock()
		return ErrNotConnected
	}
	id := c.nextID
	c.nextID++
	ch := make(chan envelope, 1)
	c.pending[id] = &pendingCall{ch: ch, progress: progress}
	c.mu.Unlock()

	msg, err := json.Marshal(request{ID: id, Op: op, Args: args})
	if err != nil {
		c.forget(id)
		return err
	}
	if err := c.write(msg); err != nil {
		c.forget(id)
		if errors.Is(err, ErrNotConnected) {
			return ErrNotConnected
		}
		return ErrLostMidway
	}
	select {
	case env := <-ch:
		if env.Error != nil {
			return env.Error
		}
		if env.OK == nil || !*env.OK {
			return &APIError{Code: "BAD_FRAME", Message: "reply has no result"}
		}
		if out != nil && len(env.Result) > 0 {
			return json.Unmarshal(env.Result, out)
		}
		return nil
	case <-ctx.Done():
		c.forget(id)
		return ctx.Err()
	case <-c.done:
		return ErrLostMidway
	}
}

func (c *Client) forget(id int64) {
	c.mu.Lock()
	delete(c.pending, id)
	c.mu.Unlock()
}

func (c *Client) write(msg []byte) error {
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn == nil {
		return ErrNotConnected
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	_ = conn.SetWriteDeadline(time.Now().Add(writeTimeout))
	return conn.WriteMessage(websocket.TextMessage, msg)
}

func (c *Client) run() {
	failures := 0
	var lastHello *Hello
	for {
		if c.isClosed() {
			return
		}
		if failures > 0 {
			c.setStatus(Status{State: StateRetrying, Failures: failures, Hello: lastHello})
			delay := c.backoff[min(failures-1, len(c.backoff)-1)]
			timer := time.NewTimer(delay)
			select {
			case <-timer.C:
			case <-c.retry:
				timer.Stop()
			case <-c.done:
				timer.Stop()
				return
			}
		}
		token := *c.token.Load()
		conn, resp, err := c.dial(token)
		if err != nil {
			failures++
			if resp != nil && (resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden) && token == *c.token.Load() {
				c.setStatus(Status{State: StateSignedOut, Failures: failures})
				return
			}
			continue
		}
		c.mu.Lock()
		if c.closed {
			c.mu.Unlock()
			conn.Close()
			return
		}
		c.conn = conn
		c.mu.Unlock()

		readDone := make(chan int, 1)
		go func() { readDone <- c.readLoop(conn) }()

		ctx, cancel := context.WithTimeout(context.Background(), connectTimout)
		var hello Hello
		err = c.Request(ctx, "hello", map[string]any{"userAgent": c.userAgent}, &hello)
		cancel()
		if err != nil {
			c.dropConn(conn)
			<-readDone
			failures++
			continue
		}
		lastHello = &hello
		failures = 0
		c.setStatus(Status{State: StateOpen, Hello: lastHello})
		for _, hook := range c.openHooksSnapshot() {
			hook()
		}
		code := <-readDone
		c.dropConn(conn)
		if code == 4401 && token == *c.token.Load() {
			c.setStatus(Status{State: StateSignedOut})
			return
		}
		failures++
	}
}

func (c *Client) isClosed() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

func (c *Client) dial(token string) (*websocket.Conn, *http.Response, error) {
	d := *websocket.DefaultDialer
	d.HandshakeTimeout = connectTimout
	d.Subprotocols = []string{"rove.v1"}
	if token != "" {
		d.Subprotocols = append(d.Subprotocols, "rove.bearer."+token)
	}
	conn, resp, err := d.Dial(c.url, nil)
	if err != nil && resp != nil && resp.Body != nil {
		resp.Body.Close()
	}
	return conn, resp, err
}

func (c *Client) readLoop(conn *websocket.Conn) int {
	conn.SetReadLimit(8 << 20)
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			var closeErr *websocket.CloseError
			if errors.As(err, &closeErr) {
				return closeErr.Code
			}
			return 0
		}
		c.handleFrame(data)
	}
}

func (c *Client) handleFrame(raw []byte) {
	var env envelope
	if json.Unmarshal(raw, &env) != nil {
		return
	}
	if env.Event != "" {
		if env.Event == "op.progress" {
			var ev struct {
				ID   int64           `json:"id"`
				Line json.RawMessage `json:"line"`
			}
			if json.Unmarshal(env.Data, &ev) == nil && ev.ID != 0 {
				c.mu.Lock()
				p := c.pending[ev.ID]
				c.mu.Unlock()
				if p != nil && p.progress != nil {
					p.progress(ev.Line)
					return
				}
			}
		}
		c.mu.Lock()
		handlers := make([]func(json.RawMessage), 0, len(c.events[env.Event]))
		for _, fn := range c.events[env.Event] {
			handlers = append(handlers, fn)
		}
		c.mu.Unlock()
		for _, fn := range handlers {
			fn(env.Data)
		}
		return
	}
	if env.ID == nil {
		return
	}
	c.mu.Lock()
	p := c.pending[*env.ID]
	delete(c.pending, *env.ID)
	c.mu.Unlock()
	if p != nil {
		p.ch <- env
	}
}

func (c *Client) dropConn(conn *websocket.Conn) {
	c.mu.Lock()
	if c.conn == conn {
		c.conn = nil
	}
	pending := c.pending
	c.pending = map[int64]*pendingCall{}
	c.mu.Unlock()
	conn.Close()
	for _, p := range pending {
		p.ch <- envelope{Error: ErrLostMidway}
	}
}

func (c *Client) setStatus(s Status) {
	c.mu.Lock()
	c.status = s
	hooks := append([]func(Status){}, c.statusHooks...)
	c.mu.Unlock()
	for _, fn := range hooks {
		fn(s)
	}
}

func (c *Client) openHooksSnapshot() []func() {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]func(){}, c.openHooks...)
}
