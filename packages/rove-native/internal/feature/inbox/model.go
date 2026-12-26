package inbox

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Status = state.Status
type TabStatus = state.TabStatus
type Engine = state.Engine
type Report = state.Report
type Changes = state.Changes
type BotSaid = state.BotSaid
type Machine = state.Machine
type Task = state.Task
type Interrupted = state.Interrupted
type Attention = state.Attention
type Option = state.Option
type GateAnswer = state.GateAnswer
type Gate = state.Gate
type Channel = state.Channel
type Payload = state.Payload
type Tab = state.Tab

const (
	unreadableTail = "\x00unreadable"
	peekLines      = 12
	handleAllDelay = 5 * time.Second
)

type Model struct {
	app     *state.App
	request func(ctx context.Context, op string, args any, out any) error
	post    func(func())

	Payload      *ui.Signal[Payload]
	Loaded       *ui.Signal[bool]
	LoadErr      *ui.Signal[string]
	Tabs         *ui.Signal[map[string][]Tab]
	Skipped      *ui.Signal[map[string]bool]
	Handled      *ui.Signal[map[string]bool]
	Answered     *ui.Signal[map[string]bool]
	Busy         *ui.Signal[map[string]bool]
	Open         *ui.Signal[string]
	Tail         *ui.Signal[map[string]string]
	ConfirmAll   *ui.Signal[bool]
	ResumeBusy   *ui.Signal[bool]
	Chosen       *ui.Signal[map[string]string]
	AnsweredText *ui.Signal[map[string]string]
	GatePick     *ui.Signal[string]
	GateLookOpen *ui.Signal[string]
	LookRev      *ui.Signal[int]
	Cursor       *ui.Signal[string]
	MessageFrom  *ui.Signal[string]
	MessageBody  *ui.Signal[string]

	mu          sync.Mutex
	inFlight    map[string]bool
	answered    map[string]bool
	onceFor     map[string]string
	lastFP      string
	drafts      map[string]*ui.Signal[string]
	ctx         *ui.Context
	clock       timerClock
	handleSeq   int
	heldCards   []Card
	heldCancel  func()
	heldToken   int
	tailGen     int
	pickedLooks map[string]avatar.Look
	botLooks    map[string]avatar.Look
	lookAsked   map[string]bool
	noFetch     bool
	inline      bool
}

type timerClock interface {
	after(d time.Duration, fn func()) func()
}

type wallClock struct{}

func (wallClock) after(d time.Duration, fn func()) func() {
	t := time.AfterFunc(d, fn)
	return func() { t.Stop() }
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
	onceSeq  atomic.Uint64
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
	m := &Model{
		app:          app,
		post:         app.Post,
		Payload:      app.Payload,
		Loaded:       ui.NewSignal(false),
		LoadErr:      ui.NewSignal(""),
		Tabs:         app.Tabs,
		Skipped:      ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		Handled:      ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		Answered:     ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		Busy:         ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		Open:         ui.NewSignal(""),
		Tail:         ui.NewSignalFunc(map[string]string{}, maps.Equal),
		ConfirmAll:   ui.NewSignal(false),
		ResumeBusy:   ui.NewSignal(false),
		Chosen:       ui.NewSignalFunc(map[string]string{}, maps.Equal),
		AnsweredText: ui.NewSignalFunc(map[string]string{}, maps.Equal),
		GatePick:     ui.NewSignal(""),
		GateLookOpen: ui.NewSignal(""),
		LookRev:      ui.NewSignal(0),
		Cursor:       ui.NewSignal(""),
		MessageFrom:  ui.NewSignal(""),
		MessageBody:  ui.NewSignal(""),
		inFlight:     map[string]bool{},
		answered:     map[string]bool{},
		onceFor:      map[string]string{},
		drafts:       map[string]*ui.Signal[string]{},
		pickedLooks:  map[string]avatar.Look{},
		botLooks:     map[string]avatar.Look{},
		lookAsked:    map[string]bool{},
		clock:        wallClock{},
	}
	app.OnPayload(func(p state.Payload) { m.publish(p) })
	return m
}

func newTestModel(app *state.App, request func(context.Context, string, any, any) error) *Model {
	m := newModel(app)
	m.request = request
	m.post = func(fn func()) { fn() }
	m.noFetch = true
	m.inline = true
	return m
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) toastNow(kind, msg string) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: "inbox-" + kind, Type: kind, Title: msg})
}

func (m *Model) toast(kind, msg string) {
	m.post(func() { m.toastNow(kind, msg) })
}

func (m *Model) toastActionNow(kind, msg, action string, run func(), id string, timeout time.Duration) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: id, Type: kind, Title: msg, Action: action, OnAction: run, Timeout: timeout})
}

func (m *Model) toastAction(kind, msg, action string, run func(), id string) {
	m.post(func() { m.toastActionNow(kind, msg, action, run, id, 8*time.Second) })
}

func (m *Model) publish(p Payload) {
	raw, _ := json.Marshal(p)
	fp := string(raw)
	if fp == m.lastFP && m.Loaded.Peek() {
		return
	}
	m.lastFP = fp
	m.Payload.Set(p)
	m.LoadErr.Set("")
	m.Loaded.Set(true)
	m.prune(p)
	if !m.noFetch {
		go m.fetchLooks(p)
	}
}

func (m *Model) fetchLooks(p Payload) {
	var need []string
	m.mu.Lock()
	for _, t := range p.Tasks {
		if !isBot(t) || t.Archived {
			continue
		}
		if !m.lookAsked[t.ID] {
			m.lookAsked[t.ID] = true
			need = append(need, t.ID)
		}
	}
	m.mu.Unlock()
	for _, id := range need {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		var reply struct {
			Look json.RawMessage `json:"look"`
		}
		err := m.do(ctx, "bots.avatar", map[string]any{"taskId": id}, &reply)
		cancel()
		if err != nil {
			continue
		}
		if len(reply.Look) == 0 || string(reply.Look) == "null" {
			continue
		}
		var look avatar.Look
		if json.Unmarshal(reply.Look, &look) != nil {
			continue
		}
		m.mu.Lock()
		m.botLooks[id] = look
		m.mu.Unlock()
		m.post(func() { m.LookRev.Update(func(v int) int { return v + 1 }) })
	}
}

func (m *Model) BotLook(id string) avatar.Look {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.botLooks[id]
}

func (m *Model) prune(p Payload) {
	open := map[string]bool{}
	for _, g := range p.Gates {
		if g.Status == "open" {
			open[g.ID] = true
		}
	}
	m.mu.Lock()
	for id := range m.answered {
		if !open[id] {
			delete(m.answered, id)
		}
	}
	m.mu.Unlock()
	m.Answered.Update(func(old map[string]bool) map[string]bool {
		next := map[string]bool{}
		for id := range old {
			if open[id] {
				next[id] = true
			}
		}
		return next
	})
	if key := m.Open.Peek(); key != "" {
		if card := m.cardByKey(key); card == nil || BuildPeek(*card, p) == nil {
			m.ClosePeek()
		}
	}
	m.ensureCursor()
}

func (m *Model) ensureCursor() {
	cards := m.VisibleCards()
	cur := m.Cursor.Peek()
	for _, c := range cards {
		if c.Key == cur {
			return
		}
	}
	if len(cards) > 0 {
		m.Cursor.Set(cards[0].Key)
	} else if cur != "" {
		m.Cursor.Set("")
	}
}

func newOnce() string {
	return "once-" + strconv.FormatUint(onceSeq.Add(1), 36)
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

func (m *Model) InFlight(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.inFlight[key]
}

func (m *Model) setFlag(sig *ui.Signal[map[string]bool], key string, on bool) {
	sig.Update(func(old map[string]bool) map[string]bool {
		next := maps.Clone(old)
		if next == nil {
			next = map[string]bool{}
		}
		if on {
			next[key] = true
		} else {
			delete(next, key)
		}
		return next
	})
}

func (m *Model) draftSignal(key string) *ui.Signal[string] {
	if s := m.drafts[key]; s != nil {
		return s
	}
	s := ui.NewSignal("")
	m.drafts[key] = s
	return s
}

func (m *Model) Draft(key string) string { return m.draftSignal(key).Peek() }

func (m *Model) SetDraft(key, text string) { m.draftSignal(key).Set(text) }

func (m *Model) ResumeSync(ctx context.Context, targets []Attention) error {
	if len(targets) == 0 {
		return m.do(ctx, "task.resumeInterrupted", map[string]any{}, nil)
	}
	for _, row := range targets {
		if err := m.do(ctx, "task.resumeInterrupted", map[string]any{"taskId": row.TaskID, "tabId": row.TabID}, nil); err != nil {
			return err
		}
	}
	return nil
}

func (m *Model) resumeAsync(rows []Attention) {
	if m.ResumeBusy.Peek() {
		return
	}
	m.ResumeBusy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := m.ResumeSync(ctx, rows)
		m.post(func() {
			m.ResumeBusy.Set(false)
			if err != nil {
				m.toastNow("error", errorText(err))
			}
		})
	}()
}

func (m *Model) cardByKey(key string) *Card {
	p := m.Payload.Peek()
	cards := BuildCards(p, m.Tabs.Peek(), m.Skipped.Peek())
	for i := range cards {
		if cards[i].Key == key {
			c := cards[i]
			return &c
		}
	}
	return nil
}

func (m *Model) VisibleCards() []Card {
	p := m.Payload.Peek()
	cards := BuildCards(p, m.Tabs.Peek(), m.Skipped.Peek())
	handled := m.Handled.Peek()
	out := cards[:0]
	for _, c := range cards {
		if handled[episodeID(c)] {
			continue
		}
		out = append(out, c)
	}
	return out
}

func (m *Model) CurrentCard() (Card, bool) {
	cards := m.VisibleCards()
	if len(cards) == 0 {
		return Card{}, false
	}
	key := m.Cursor.Peek()
	for _, c := range cards {
		if c.Key == key {
			return c, true
		}
	}
	return cards[0], true
}

func (m *Model) MoveCursor(by int) {
	cards := m.VisibleCards()
	if len(cards) == 0 {
		return
	}
	at := 0
	found := false
	key := m.Cursor.Peek()
	for i, c := range cards {
		if c.Key == key {
			at = i
			found = true
			break
		}
	}
	if !found {
		if by < 0 {
			at = len(cards) - 1
		}
		m.Cursor.Set(cards[at].Key)
		return
	}
	at += by
	if at < 0 {
		at = 0
	}
	if at >= len(cards) {
		at = len(cards) - 1
	}
	m.Cursor.Set(cards[at].Key)
}

func (m *Model) OpenCard(card Card) {
	peek := BuildPeek(card, m.Payload.Peek())
	if peek != nil && (len(peek.Gates) > 0 || peek.Mode == PeekMessage) {
		m.OpenPeek(card.Key)
		return
	}
	if card.Attention != nil && card.Attention.Unread {
		m.episodeAsync(*card.Attention, "read")
	}
	m.OpenTab(card)
}

func errorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.Peek("inbox.notConnected")
		}
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}
