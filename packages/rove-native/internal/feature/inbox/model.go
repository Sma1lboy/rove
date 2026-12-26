package inbox

import (
	"context"
	"encoding/json"
	"maps"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type Model struct {
	app *state.App
	reg *feature.Registry
	ctx *ui.Context

	open       *ui.Signal[bool]
	cursor     *ui.Signal[string]
	peeked     *ui.Signal[string]
	confirm    *ui.Signal[bool]
	tick       *ui.Signal[int]
	skipped    *ui.Signal[map[string]bool]
	busy       *ui.Signal[map[string]bool]
	answered   *ui.Signal[map[string]string]
	chosen     *ui.Signal[map[string]string]
	step       *ui.Signal[string]
	faceOpen   *ui.Signal[string]
	looks      *ui.Signal[int]
	tail       *ui.Signal[tailState]
	message    *ui.Signal[messageState]
	drafts     map[string]*ui.Signal[string]
	gen        int
	stopTick   func()
	replying   *Card
	replyingAt int
	engaged    bool
	reveal     string

	mu       sync.Mutex
	inFlight map[string]bool
	onceFor  map[string]string
	picked   map[string]avatar.Look
	botLooks map[string]avatar.Look
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

func newModel(app *state.App) *Model {
	flags := func() *ui.Signal[map[string]bool] { return ui.NewSignalFunc(map[string]bool{}, maps.Equal) }
	texts := func() *ui.Signal[map[string]string] { return ui.NewSignalFunc(map[string]string{}, maps.Equal) }
	return &Model{
		app:      app,
		open:     ui.NewSignal(false),
		cursor:   ui.NewSignal(""),
		peeked:   ui.NewSignal(""),
		confirm:  ui.NewSignal(false),
		tick:     ui.NewSignal(0),
		skipped:  flags(),
		busy:     flags(),
		answered: texts(),
		chosen:   texts(),
		step:     ui.NewSignal(""),
		faceOpen: ui.NewSignal(""),
		looks:    ui.NewSignal(0),
		tail:     ui.NewSignalFunc(tailState{}, func(a, b tailState) bool { return a == b }),
		message:  ui.NewSignal(messageState{}),
		drafts:   map[string]*ui.Signal[string]{},
		inFlight: map[string]bool{},
		onceFor:  map[string]string{},
		picked:   map[string]avatar.Look{},
		botLooks: map[string]avatar.Look{},
	}
}

func put[V any](sig *ui.Signal[map[string]V], key string, value V) {
	next := maps.Clone(sig.Peek())
	if next == nil {
		next = map[string]V{}
	}
	next[key] = value
	sig.Set(next)
}

func drop[V any](sig *ui.Signal[map[string]V], keys ...string) {
	next := maps.Clone(sig.Peek())
	for _, key := range keys {
		delete(next, key)
	}
	sig.Set(next)
}

func (m *Model) claim(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.inFlight[key] {
		return false
	}
	m.inFlight[key] = true
	return true
}

func (m *Model) release(key string) {
	m.mu.Lock()
	delete(m.inFlight, key)
	m.mu.Unlock()
}

func (m *Model) call(timeout time.Duration, op string, args, out any, done func(error)) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		err := m.app.Client.Request(ctx, op, args, out)
		m.app.Post(func() { done(err) })
	}()
}

func (m *Model) toast(kind, message string) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Type: kind, Title: message})
	}
}

func (m *Model) fail(err error) {
	if err != nil {
		m.toast("error", errorText(err))
	}
}

func (m *Model) draft(key string) *ui.Signal[string] {
	sig := m.drafts[key]
	if sig == nil {
		sig = ui.NewSignal("")
		m.drafts[key] = sig
	}
	return sig
}

func (m *Model) cards() (attention, recent []Card) {
	p, tabs, botID := m.app.Payload.Get(), m.app.Tabs.Get(), m.app.InboxBot.Get()
	attention = attentionCards(p, tabs, m.skipped.Get(), botID)
	if peeked := m.peeked.Get(); m.replying != nil && m.replying.Key == peeked {
		found := false
		for _, c := range attention {
			found = found || c.Key == peeked
		}
		if !found {
			at := min(m.replyingAt, len(attention))
			attention = append(attention[:at:at], append([]Card{*m.replying}, attention[at:]...)...)
		}
	}
	if botID == "" {
		recent = recentCards(p, tabs, m.app.Visits.Get(), attention)
	}
	return attention, recent
}

func (m *Model) rows() []Card {
	attention, recent := m.cards()
	return append(attention, recent...)
}

func (m *Model) card(key string) (Card, int, bool) {
	for i, c := range m.rows() {
		if c.Key == key {
			return c, i, true
		}
	}
	return Card{}, 0, false
}

func (m *Model) current(rows []Card) (Card, bool) {
	key := m.cursor.Peek()
	for _, c := range rows {
		if c.Key == key {
			return c, true
		}
	}
	if len(rows) == 0 {
		return Card{}, false
	}
	return rows[0], true
}

func (m *Model) move(by int) {
	rows := m.rows()
	current, ok := m.current(rows)
	if !ok {
		return
	}
	for i, c := range rows {
		if c.Key == current.Key {
			m.cursor.Set(rows[max(0, min(len(rows)-1, i+by))].Key)
			return
		}
	}
}

func (m *Model) show() {
	if m.open.Peek() {
		return
	}
	m.cursor.Set("")
	m.engaged = false
	m.confirm.Set(false)
	m.closePeek()
	m.open.Set(true)
	m.fetchBotLooks()
	m.scheduleTick()
}

func (m *Model) hide() {
	m.closePeek()
	m.confirm.Set(false)
	m.open.Set(false)
	m.app.InboxBot.Set("")
	if m.stopTick != nil {
		m.stopTick()
		m.stopTick = nil
	}
}

func (m *Model) scheduleTick() {
	if m.ctx == nil {
		return
	}
	m.stopTick = m.ctx.After(30*time.Second, func() {
		if m.open.Peek() {
			m.tick.Update(func(v int) int { return v + 1 })
			m.scheduleTick()
		}
	})
}

func (m *Model) fetchBotLooks() {
	for _, t := range m.app.Payload.Peek().Tasks {
		if t.Connector != "bot" || t.Archived {
			continue
		}
		id := t.ID
		var reply struct {
			Look json.RawMessage `json:"look"`
		}
		m.call(10*time.Second, "bots.avatar", map[string]any{"taskId": id}, &reply, func(err error) {
			var look avatar.Look
			if err != nil || json.Unmarshal(reply.Look, &look) != nil {
				return
			}
			m.mu.Lock()
			m.botLooks[id] = look
			m.mu.Unlock()
			m.looks.Update(func(v int) int { return v + 1 })
		})
	}
}

func (m *Model) botLook(id string) avatar.Look {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.botLooks[id]
}

func (m *Model) gateLook(g state.Gate) (avatar.Look, bool) {
	if look, ok := m.picked[g.ID]; ok {
		return look, true
	}
	var look avatar.Look
	if len(g.Look) == 0 || string(g.Look) == "null" || json.Unmarshal(g.Look, &look) != nil {
		return look, false
	}
	return look, true
}
