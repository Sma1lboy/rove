package inbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Status struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	AutoResumes bool    `json:"autoResumes"`
	Since       float64 `json:"since"`
}

type TabStatus struct {
	Kind string `json:"kind"`
	Pane string `json:"pane"`
}

type Engine struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Report struct {
	Summary string `json:"summary"`
	At      string `json:"at"`
}

type Changes struct {
	Added      int  `json:"added"`
	Deleted    int  `json:"deleted"`
	Unreadable bool `json:"unreadable"`
}

type BotSaid struct {
	Text  string `json:"text"`
	From  string `json:"from"`
	Fresh bool   `json:"fresh"`
	Quiet bool   `json:"quiet"`
}

type Machine struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Stale bool   `json:"stale"`
}

type Task struct {
	ID               string               `json:"id"`
	Title            string               `json:"title"`
	Label            string               `json:"label"`
	Branch           string               `json:"branch"`
	Repo             string               `json:"repo"`
	RepoID           string               `json:"repoId"`
	Kind             string               `json:"kind"`
	Status           string               `json:"status"`
	Group            string               `json:"group"`
	Connector        string               `json:"connector"`
	Model            string               `json:"model"`
	RowStatus        *Status              `json:"rowStatus"`
	TabStatus        map[string]TabStatus `json:"tabStatus"`
	Engine           *Engine              `json:"engine"`
	Report           *Report              `json:"report"`
	Changes          *Changes             `json:"changes"`
	BotSaid          *BotSaid             `json:"botSaid"`
	Deleting         bool                 `json:"deleting"`
	Archived         bool                 `json:"archived"`
	Routine          bool                 `json:"routine"`
	NoProject        bool                 `json:"noProject"`
	InboxBot         bool                 `json:"inboxBot"`
	ParentTaskID     string               `json:"parentTaskId"`
	DispatcherTaskID string               `json:"dispatcherTaskId"`
	Machine          *Machine             `json:"machine"`
	CreatedAt        string               `json:"createdAt"`
	UpdatedAt        string               `json:"updatedAt"`
}

func (t Task) Name() string {
	if t.Label != "" {
		return t.Label
	}
	return t.Title
}

type Interrupted struct {
	Reason     string  `json:"reason"`
	StartedAt  float64 `json:"startedAt"`
	StoppedAt  float64 `json:"stoppedAt"`
	ResumingAt float64 `json:"resumingAt"`
	Needs      *string `json:"needs"`
}

type Attention struct {
	Pane         string       `json:"pane"`
	EpisodeKey   string       `json:"episodeKey"`
	Later        bool         `json:"later"`
	TaskID       string       `json:"taskId"`
	TabID        string       `json:"tabId"`
	State        string       `json:"state"`
	Unread       bool         `json:"unread"`
	At           float64      `json:"at"`
	Label        string       `json:"label"`
	DeliveryID   string       `json:"deliveryId"`
	AutomationID string       `json:"automationId"`
	GateID       string       `json:"gateId"`
	Interrupted  *Interrupted `json:"interrupted"`
}

type Option struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type GateAnswer struct {
	Option string          `json:"option"`
	Text   string          `json:"text"`
	Look   json.RawMessage `json:"look"`
}

type Gate struct {
	ID          string          `json:"id"`
	TaskID      string          `json:"taskId"`
	TabID       string          `json:"tabId"`
	Question    string          `json:"question"`
	Options     []Option        `json:"options"`
	Recommended string          `json:"recommended"`
	Context     string          `json:"context"`
	Group       string          `json:"group"`
	Held        bool            `json:"held"`
	Status      string          `json:"status"`
	Answer      *GateAnswer     `json:"answer"`
	Unsure      bool            `json:"unsure"`
	Sending     bool            `json:"sending"`
	Handoff     string          `json:"handoff"`
	Label       string          `json:"label"`
	CreatedAt   string          `json:"createdAt"`
	Look        json.RawMessage `json:"look"`
}

type Channel struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Icon      string `json:"icon"`
	CreatedAt string `json:"createdAt"`
}

type Payload struct {
	Rev           int         `json:"rev"`
	Tasks         []Task      `json:"tasks"`
	Attention     []Attention `json:"attention"`
	Gates         []Gate      `json:"gates"`
	Archived      []Task      `json:"archived"`
	InboxChannels []Channel   `json:"inboxChannels"`
}

type Tab struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Title       string `json:"title"`
	EngineName  string `json:"engineName"`
	Alive       *bool  `json:"alive"`
	EngineAlive *bool  `json:"engineAlive"`
}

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
	tabsBusy    bool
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
		Payload:      ui.NewSignalFunc(Payload{}, nil),
		Loaded:       ui.NewSignal(false),
		LoadErr:      ui.NewSignal(""),
		Tabs:         ui.NewSignalFunc(map[string][]Tab{}, nil),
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
	app.Client.On("tasks", func(raw json.RawMessage) {
		var p Payload
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		app.Post(func() { m.publish(p) })
	})
	app.Client.On("tasks.patch", func(json.RawMessage) {
		go m.refresh()
	})
	app.Client.On("tabs", func(raw json.RawMessage) {
		var ev struct {
			TaskIDs []string `json:"taskIds"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		app.Post(func() {
			next := maps.Clone(m.Tabs.Peek())
			if next == nil {
				next = map[string][]Tab{}
			}
			for _, id := range ev.TaskIDs {
				delete(next, id)
			}
			m.Tabs.Set(next)
			if !m.noFetch {
				go m.fetchTabs(m.Payload.Peek())
			}
		})
	})
	app.Client.OnOpen(func() { go m.refresh() })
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

func (m *Model) refresh() {
	if !m.app.IsOpen() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var p Payload
	err := m.do(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &p)
	if err != nil {
		m.post(func() {
			if m.Loaded.Peek() {
				return
			}
			m.LoadErr.Set(errorText(err))
		})
		return
	}
	m.post(func() {
		m.LoadErr.Set("")
		m.publish(p)
	})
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
		go m.fetchTabs(p)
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

func (m *Model) fetchTabs(p Payload) {
	ids := map[string]bool{}
	for _, a := range p.Attention {
		if a.TaskID != "" {
			ids[a.TaskID] = true
		}
	}
	for _, g := range p.Gates {
		if g.TaskID != "" {
			ids[g.TaskID] = true
		}
	}
	if len(ids) == 0 {
		return
	}
	have := m.Tabs.Peek()
	var need []string
	for id := range ids {
		if _, ok := have[id]; !ok {
			need = append(need, id)
		}
	}
	if len(need) == 0 {
		return
	}
	sort.Strings(need)
	if len(need) > 200 {
		need = need[:200]
	}
	m.mu.Lock()
	if m.tabsBusy {
		m.mu.Unlock()
		return
	}
	m.tabsBusy = true
	m.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		TabsByTask map[string][]Tab `json:"tabsByTask"`
	}
	err := m.do(ctx, "tasks.tabs", map[string]any{"taskIds": need}, &reply)
	m.mu.Lock()
	m.tabsBusy = false
	m.mu.Unlock()
	if err != nil || len(reply.TabsByTask) == 0 {
		return
	}
	m.post(func() {
		next := maps.Clone(m.Tabs.Peek())
		if next == nil {
			next = map[string][]Tab{}
		}
		for id, list := range reply.TabsByTask {
			next[id] = list
		}
		m.Tabs.Set(next)
	})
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

func (m *Model) markAnswered(id string) {
	m.mu.Lock()
	m.answered[id] = true
	m.mu.Unlock()
	m.post(func() { m.setFlag(m.Answered, id, true) })
}

func (m *Model) markAnsweredNow(id string) {
	m.mu.Lock()
	m.answered[id] = true
	m.mu.Unlock()
	m.setFlag(m.Answered, id, true)
}

func (m *Model) isAnswered(gate Gate) bool {
	if gate.Status == "answered" {
		return true
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.answered[gate.ID]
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

func gateDraftKey(id string) string { return "gate/" + id }

func replyDraftKey(taskID, tabID string) string { return "reply/" + taskID + "/" + tabID }

type GateReply struct {
	Delivered bool `json:"delivered"`
	Pending   bool `json:"pending"`
}

func (m *Model) answerClaimed(ctx context.Context, gate Gate, option, text string, look *avatar.Look) (GateReply, error) {
	args := map[string]any{"gateId": gate.ID, "background": true}
	if option != "" {
		args["option"] = option
	} else {
		args["text"] = text
	}
	if look != nil {
		args["look"] = look
	}
	var reply GateReply
	err := m.do(ctx, "gate.answer", args, &reply)
	return reply, err
}

func (m *Model) AnswerSync(ctx context.Context, gate Gate, option, text string) (bool, GateReply, error) {
	return m.AnswerWithLookSync(ctx, gate, option, text, nil)
}

func (m *Model) AnswerWithLookSync(ctx context.Context, gate Gate, option, text string, look *avatar.Look) (bool, GateReply, error) {
	if m.isAnswered(gate) {
		return false, GateReply{}, nil
	}
	key := "gate:" + gate.ID
	if !m.claim(key) {
		return false, GateReply{}, nil
	}
	defer m.release(key)
	reply, err := m.answerClaimed(ctx, gate, option, text, look)
	if err != nil {
		return true, GateReply{}, err
	}
	m.markAnswered(gate.ID)
	return true, reply, nil
}

func (m *Model) PickedLook(gateID string) (avatar.Look, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	look, ok := m.pickedLooks[gateID]
	return look, ok
}

func (m *Model) SetPickedLook(gateID string, look avatar.Look) {
	m.mu.Lock()
	m.pickedLooks[gateID] = look
	m.mu.Unlock()
	m.LookRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) answerGateAsync(gate Gate, option, text string) {
	if m.isAnswered(gate) {
		return
	}
	key := "gate:" + gate.ID
	if !m.claim(key) {
		return
	}
	if option != "" {
		m.Chosen.Update(func(old map[string]string) map[string]string {
			next := maps.Clone(old)
			if next == nil {
				next = map[string]string{}
			}
			next[gate.ID] = option
			return next
		})
	}
	m.setFlag(m.Busy, key, true)
	var lookPtr *avatar.Look
	if look, ok := m.PickedLook(gate.ID); ok {
		lookPtr = &look
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		reply, err := m.answerClaimed(ctx, gate, option, text, lookPtr)
		m.post(func() {
			if err != nil {
				m.Chosen.Update(func(old map[string]string) map[string]string {
					next := maps.Clone(old)
					delete(next, gate.ID)
					return next
				})
				m.toastNow("error", errorText(err))
				m.setFlag(m.Busy, key, false)
				m.release(key)
				return
			}
			m.markAnsweredNow(gate.ID)
			label := text
			if option != "" {
				label = option
				for _, o := range gate.Options {
					if o.Key == option {
						label = o.Label
						break
					}
				}
			}
			m.AnsweredText.Update(func(old map[string]string) map[string]string {
				next := maps.Clone(old)
				if next == nil {
					next = map[string]string{}
				}
				next[gate.ID] = label
				return next
			})
			if text != "" {
				m.SetDraft(gateDraftKey(gate.ID), "")
			}
			if !reply.Delivered && !reply.Pending {
				m.toastNow("info", i18n.Peek("inbox.gateKept"))
			}
			m.setFlag(m.Busy, key, false)
			m.release(key)
		})
	}()
}

func (m *Model) ResendGateSync(ctx context.Context, gateID string) error {
	return m.do(ctx, "gate.resend", map[string]any{"gateId": gateID}, nil)
}

func (m *Model) resendAsync(gateID string) {
	key := "resend:" + gateID
	if !m.claim(key) {
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.ResendGateSync(ctx, gateID)
		m.post(func() {
			m.release(key)
			m.setFlag(m.Busy, key, false)
			if err != nil {
				m.toastNow("error", errorText(err))
			}
		})
	}()
}

func (m *Model) SkipSync(ctx context.Context, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	for _, id := range ids {
		m.setFlag(m.Skipped, id, true)
	}
	err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
	if err != nil {
		for _, id := range ids {
			m.setFlag(m.Skipped, id, false)
		}
		return err
	}
	return nil
}

func (m *Model) skipAsync(ids []string) {
	if len(ids) == 0 {
		return
	}
	for _, id := range ids {
		m.setFlag(m.Skipped, id, true)
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
		m.post(func() {
			if err != nil {
				for _, id := range ids {
					m.setFlag(m.Skipped, id, false)
				}
				var api *bridge.APIError
				if errors.As(err, &api) && api.Code == "GATE_NOT_OPEN" {
					m.toastNow("error", i18n.Peek("inbox.skipSettled"))
				} else {
					m.toastNow("error", errorText(err))
				}
				return
			}
			undo := func() {
				go func() {
					ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
					defer cancel()
					uerr := m.do(ctx, "gate.unskip", map[string]any{"gateIds": ids}, nil)
					m.post(func() {
						if uerr != nil {
							var api *bridge.APIError
							if errors.As(uerr, &api) && api.Code == "GATE_NOT_OPEN" {
								m.toastNow("error", i18n.Peek("inbox.skipSettled"))
							} else {
								m.toastNow("error", errorText(uerr))
							}
							return
						}
						for _, id := range ids {
							m.setFlag(m.Skipped, id, false)
						}
					})
				}()
			}
			m.toastActionNow("info", i18n.Peek("inbox.skipped"), i18n.Peek("inbox.undo"), undo, "inbox-skip-"+strings.Join(ids, ","), 8*time.Second)
		})
	}()
}

func (m *Model) EpisodeSync(ctx context.Context, row Attention, action string) error {
	if action == "read" && !row.Unread {
		return nil
	}
	if (row.GateID != "" || row.State == "decision_needed") && action != "read" {
		return nil
	}
	args := map[string]any{"action": action, "at": row.At, "taskId": row.TaskID}
	if row.GateID != "" {
		args["gateId"] = row.GateID
	} else if row.EpisodeKey != "" {
		args["key"] = row.EpisodeKey
	}
	return m.do(ctx, "attention.update", args, nil)
}

func (m *Model) episodeAsync(row Attention, action string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.EpisodeSync(ctx, row, action)
		if err != nil {
			m.toast("error", errorText(err))
		}
	}()
}

func episodeID(card Card) string {
	return fmt.Sprintf("%s@%v", card.Key, card.At)
}

func (m *Model) HandleAll(cards []Card) {
	clearable := make([]Card, 0, len(cards))
	for _, c := range cards {
		if c.Attention == nil || c.Attention.GateID != "" || c.Attention.State == "decision_needed" || c.Attention.Later {
			continue
		}
		clearable = append(clearable, c)
	}
	if len(clearable) == 0 {
		return
	}
	if m.heldCancel != nil {
		m.heldCancel()
		m.heldCancel = nil
		m.settleHeld()
	}
	m.handleSeq++
	token := m.handleSeq
	m.heldToken = token
	m.heldCards = clearable
	for _, c := range clearable {
		m.setFlag(m.Handled, episodeID(c), true)
	}
	msg := fmt.Sprintf(i18n.Peek("inbox.ackedAll"), len(clearable))
	m.toastActionNow("success", msg, i18n.Peek("inbox.undo"), func() { m.UndoHandleAll(token) }, "inbox-handle-all", handleAllDelay)
	m.heldCancel = m.clock.after(handleAllDelay, func() {
		m.post(func() {
			if m.heldToken != token {
				return
			}
			m.settleHeld()
		})
	})
}

func (m *Model) UndoHandleAll(token int) {
	m.post(func() {
		if m.heldToken != token {
			return
		}
		if m.heldCancel != nil {
			m.heldCancel()
			m.heldCancel = nil
		}
		cards := m.heldCards
		m.heldCards = nil
		for _, c := range cards {
			m.setFlag(m.Handled, episodeID(c), false)
		}
	})
}

func (m *Model) settleHeld() {
	if m.ctx != nil {
		m.ctx.CloseToast("inbox-handle-all")
	}
	cards := m.heldCards
	m.heldCards = nil
	if m.heldCancel != nil {
		m.heldCancel()
		m.heldCancel = nil
	}
	if len(cards) == 0 {
		return
	}
	run := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var failed []Card
		for _, c := range cards {
			if c.Attention == nil {
				continue
			}
			if err := m.EpisodeSync(ctx, *c.Attention, "handle"); err != nil {
				failed = append(failed, c)
			}
		}
		if len(failed) == 0 {
			return
		}
		m.post(func() {
			for _, c := range failed {
				m.setFlag(m.Handled, episodeID(c), false)
			}
			m.toast("error", fmt.Sprintf(i18n.Peek("inbox.ackFailed"), len(failed)))
		})
	}
	if m.inline {
		run()
		return
	}
	go run()
}

func (m *Model) IsHandled(card Card) bool {
	return m.Handled.Peek()[episodeID(card)]
}

func (m *Model) SideCard(card Card, action string) {
	m.episodeAsync(*card.Attention, action)
}

func unreadableSend(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "UNCONFIRMED":
			return true
		case "NOT_CONNECTED":
			return api.Sent
		}
		return false
	}
	return errors.Is(err, context.DeadlineExceeded)
}

func (m *Model) replyClaimed(ctx context.Context, draftKey, taskID, tabID, prompt string) (bridge.SendReply, error) {
	m.mu.Lock()
	once := m.onceFor[draftKey+"\x00"+prompt]
	if once == "" {
		once = newOnce()
		m.onceFor[draftKey+"\x00"+prompt] = once
	}
	m.mu.Unlock()
	var reply bridge.SendReply
	err := m.do(ctx, "tab.send", map[string]any{
		"taskId": taskID,
		"tabId":  tabID,
		"prompt": prompt,
		"aside":  true,
		"once":   once,
	}, &reply)
	if err == nil && (reply.Delivered || reply.Queued) {
		m.mu.Lock()
		delete(m.onceFor, draftKey+"\x00"+prompt)
		m.mu.Unlock()
		m.forgetSent(draftKey, prompt)
		return reply, nil
	}
	if err != nil && unreadableSend(err) {
		var api *bridge.APIError
		if errors.As(err, &api) && api.Spent {
			m.mu.Lock()
			m.onceFor[draftKey+"\x00"+prompt] = newOnce()
			m.mu.Unlock()
		}
	} else {
		m.mu.Lock()
		delete(m.onceFor, draftKey+"\x00"+prompt)
		m.mu.Unlock()
	}
	return reply, err
}

func (m *Model) forgetSent(draftKey, prompt string) {
	m.post(func() {
		sig := m.draftSignal(draftKey)
		if strings.TrimSpace(sig.Peek()) == strings.TrimSpace(prompt) {
			sig.Set("")
		}
	})
}

func (m *Model) SendReplySync(ctx context.Context, draftKey, taskID, tabID, prompt string) (bool, bridge.SendReply, error) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return false, bridge.SendReply{}, nil
	}
	key := "reply:" + taskID + "/" + tabID
	if !m.claim(key) {
		return false, bridge.SendReply{}, nil
	}
	defer m.release(key)
	reply, err := m.replyClaimed(ctx, draftKey, taskID, tabID, prompt)
	return true, reply, err
}

func (m *Model) sendReplyAsync(draftKey, taskID, tabID, prompt, label string, onSent func()) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return
	}
	key := "reply:" + taskID + "/" + tabID
	if !m.claim(key) {
		return
	}
	if !m.app.IsOpen() {
		m.release(key)
		m.toast("error", i18n.Peek("inbox.notConnected"))
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		reply, err := m.replyClaimed(ctx, draftKey, taskID, tabID, prompt)
		m.post(func() {
			m.release(key)
			m.setFlag(m.Busy, key, false)
			if err == nil && (reply.Delivered || reply.Queued) {
				msg := fmt.Sprintf(i18n.Peek("inbox.replied"), label)
				m.toastNow("success", msg)
				if onSent != nil {
					onSent()
				}
				return
			}
			reason := ""
			if err != nil {
				reason = errorText(err)
			} else {
				reason = reply.Reason
			}
			msg := i18n.Peek("inbox.sendFailed")
			if reason != "" {
				msg += reason
			}
			m.toastNow("error", msg)
		})
	}()
}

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

func tailOf(lines []string) []string {
	rows := make([]string, len(lines))
	for i, l := range lines {
		rows[i] = strings.TrimRight(l, " \t\r")
	}
	end := len(rows)
	for end > 0 && rows[end-1] == "" {
		end--
	}
	start := 0
	for start < end && rows[start] == "" {
		start++
	}
	if end-start > peekLines {
		start = end - peekLines
	}
	if start >= end {
		return nil
	}
	return rows[start:end]
}

func (m *Model) OpenPeek(key string) {
	if key == "" || m.Open.Peek() == key {
		m.ClosePeek()
		return
	}
	m.Open.Set(key)
	if card := m.cardByKey(key); card != nil && card.Attention != nil && card.Attention.Unread {
		m.episodeAsync(*card.Attention, "read")
	}
	m.tailGen++
	gen := m.tailGen
	m.Tail.Update(func(old map[string]string) map[string]string {
		next := maps.Clone(old)
		if next == nil {
			next = map[string]string{}
		}
		delete(next, key)
		return next
	})
	card := m.cardByKey(key)
	if card == nil || card.TaskID == "" {
		return
	}
	if card.Attention == nil || card.Attention.Pane != "" || isRoutineState(card.Attention.State) {
		return
	}
	if card.Task != nil && card.Task.Connector == "inbox" && card.TabID == "" {
		m.loadMessage(card.TaskID)
		return
	}
	if card.TabID == "" {
		return
	}
	taskID, tabID := card.TaskID, card.TabID
	var poll func()
	poll = func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			var reply struct {
				Terminal *struct {
					Tail []string `json:"tail"`
				} `json:"terminal"`
			}
			err := m.do(ctx, "output.read", map[string]any{"taskId": taskID, "tab": tabID, "source": "terminal", "limit": peekLines}, &reply)
			m.post(func() {
				if m.tailGen != gen || m.Open.Peek() != key {
					return
				}
				val := unreadableTail
				if err == nil {
					lines := []string(nil)
					if reply.Terminal != nil {
						lines = tailOf(reply.Terminal.Tail)
					}
					val = strings.Join(lines, "\n")
				}
				m.Tail.Update(func(old map[string]string) map[string]string {
					next := maps.Clone(old)
					if next == nil {
						next = map[string]string{}
					}
					if old[key] == val {
						return next
					}
					next[key] = val
					return next
				})
				m.clock.after(2*time.Second, func() {
					m.post(func() {
						if m.tailGen == gen && m.Open.Peek() == key && m.app.Page.Peek() == "inbox" {
							poll()
						}
					})
				})
			})
		}()
	}
	poll()
}

type message struct {
	From string `json:"from"`
	Icon string `json:"icon"`
	At   string `json:"at"`
	Text string `json:"text"`
}

func (m *Model) loadMessage(taskID string) {
	m.MessageFrom.Set("")
	m.MessageBody.Set("")
	gen := m.tailGen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			From     string    `json:"from"`
			Icon     string    `json:"icon"`
			At       string    `json:"at"`
			Text     string    `json:"text"`
			Messages []message `json:"messages"`
		}
		err := m.do(ctx, "inbox.message", map[string]any{"id": taskID}, &reply)
		m.post(func() {
			if m.tailGen != gen || m.Open.Peek() == "" {
				return
			}
			if err != nil {
				m.MessageBody.Set(unreadableTail)
				return
			}
			msgs := reply.Messages
			if len(msgs) == 0 {
				msgs = []message{{From: reply.From, Icon: reply.Icon, At: reply.At, Text: reply.Text}}
			}
			for i, j := 0, len(msgs)-1; i < j; i, j = i+1, j-1 {
				msgs[i], msgs[j] = msgs[j], msgs[i]
			}
			var body []string
			from := ""
			for _, msg := range msgs {
				if from == "" {
					from = msg.From
				}
				text := strings.TrimSpace(msg.Text)
				if text == "" {
					continue
				}
				if msg.From != "" && msg.From != from {
					text = msg.From + ": " + text
				}
				body = append(body, text)
			}
			m.MessageFrom.Set(from)
			m.MessageBody.Set(strings.Join(body, "\n\n"))
		})
	}()
}

func (m *Model) ToAgentAsync(taskID string) {
	key := "toAgent:" + taskID
	if !m.claim(key) {
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "inbox.toAgent", map[string]any{"id": taskID}, nil)
		m.post(func() {
			m.setFlag(m.Busy, key, false)
			m.release(key)
			if err != nil {
				m.toastNow("error", errorText(err))
				return
			}
			m.toastNow("success", i18n.Peek("inbox.toAgentStarted"))
		})
	}()
}

func (m *Model) ClosePeek() {
	m.tailGen++
	if m.Open.Peek() != "" {
		m.Open.Set("")
	}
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

func GateLookOf(g Gate) (avatar.Look, bool) {
	if len(g.Look) == 0 || string(g.Look) == "null" {
		return avatar.Look{}, false
	}
	var l avatar.Look
	if json.Unmarshal(g.Look, &l) != nil {
		return avatar.Look{}, false
	}
	return l, true
}

func (m *Model) CurrentLook(g Gate) (avatar.Look, bool) {
	if l, ok := m.PickedLook(g.ID); ok {
		return l, true
	}
	return GateLookOf(g)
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

func (m *Model) OpenTask(taskID string) {
	if taskID == "" {
		return
	}
	m.ClosePeek()
	m.app.Select(taskID)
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
	m.OpenTask(card.TaskID)
}

func (m *Model) MarkCard(card Card, action string) {
	if card.Attention == nil {
		return
	}
	if action == "laterOrRestore" {
		if card.Attention.Later {
			action = "restore"
		} else {
			action = "later"
		}
	}
	if action == "handle" && card.Attention.GateID != "" {
		m.toast("info", i18n.Peek("inbox.answerFirst"))
		return
	}
	if card.Attention.GateID != "" || card.Attention.State == "decision_needed" {
		m.toast("info", i18n.Peek("inbox.answerFirst"))
		return
	}
	if m.Open.Peek() == card.Key {
		m.ClosePeek()
	}
	m.episodeAsync(*card.Attention, action)
}

func (m *Model) PressKeysSync(ctx context.Context, taskID, tabID, data string) error {
	stream := taskID + "::" + tabID
	if err := m.do(ctx, "term.attach", map[string]any{"taskId": taskID, "tabId": tabID}, nil); err != nil {
		return err
	}
	defer func() {
		_ = m.do(ctx, "term.detach", map[string]any{"stream": stream}, nil)
	}()
	return m.do(ctx, "term.input", map[string]any{"stream": stream, "data": data}, nil)
}

func (m *Model) pressAsync(taskID, tabID, data string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := m.PressKeysSync(ctx, taskID, tabID, data); err != nil {
			m.toast("error", errorText(err))
		}
	}()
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
