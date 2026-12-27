package bots

import (
	"context"
	"encoding/json"
	"maps"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type Model struct {
	app     *state.App
	request func(ctx context.Context, op string, args any, out any) error
	post    func(func())

	Payload     *ui.Signal[Payload]
	Loaded      *ui.Signal[bool]
	LoadErr     *ui.Signal[string]
	Engines     *ui.Signal[EnginesInfo]
	LookRev     *ui.Signal[int]
	Tab         *ui.Signal[string]
	Query       *ui.Signal[string]
	Selected    *ui.Signal[string]
	NewConvOpen *ui.Signal[bool]
	Busy        *ui.Signal[map[string]bool]

	GroupList     *ui.Signal[[]BotGroup]
	GroupsLoaded  *ui.Signal[bool]
	GroupsErr     *ui.Signal[string]
	GroupID       *ui.Signal[string]
	GroupErr      *ui.Signal[string]
	Thread        *ui.Signal[GroupThread]
	History       *ui.Signal[[]GroupTurn]
	Turns         *ui.Signal[[]GroupTurn]
	ThreadRoot    *ui.Signal[string]
	ThreadTurns   *ui.Signal[[]GroupTurn]
	ThreadList    *ui.Signal[[]GroupThreadItem]
	GroupMediaRev *ui.Signal[int]
	GroupInfo     *ui.Signal[map[string]string]
	Board         *ui.Signal[GroupBoard]
	BoardErr      *ui.Signal[string]
	SideOpen      *ui.Signal[bool]
	SideTab       *ui.Signal[string]

	mu           sync.Mutex
	inFlight     map[string]bool
	onceFor      map[string]string
	onceSeq      uint64
	lastFP       string
	drafts       map[string]*ui.Signal[string]
	ctx          *ui.Context
	looks        map[string]avatar.Look
	images       map[string]map[string]ui.ImageSource
	media        map[string]ui.ImageSource
	mediaAsked   map[string]bool
	lookAsked    map[string]bool
	engineAsked  bool
	groupPollGen int
}

type HandoffSource struct {
	From string
	Item string
	Text string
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
	m := &Model{
		app:           app,
		post:          app.Post,
		Payload:       ui.NewSignalFunc(Payload{}, nil),
		Loaded:        ui.NewSignal(false),
		LoadErr:       ui.NewSignal(""),
		Engines:       ui.NewSignalFunc(EnginesInfo{}, nil),
		LookRev:       ui.NewSignal(0),
		Tab:           ui.NewSignal("visible"),
		Query:         ui.NewSignal(""),
		Selected:      ui.NewSignal(""),
		NewConvOpen:   ui.NewSignal(false),
		Busy:          ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		GroupList:     ui.NewSignalFunc([]BotGroup(nil), nil),
		GroupsLoaded:  ui.NewSignal(false),
		GroupsErr:     ui.NewSignal(""),
		GroupID:       ui.NewSignal(""),
		GroupErr:      ui.NewSignal(""),
		Thread:        ui.NewSignalFunc(GroupThread{}, nil),
		History:       ui.NewSignalFunc([]GroupTurn(nil), nil),
		Turns:         ui.NewSignalFunc([]GroupTurn(nil), nil),
		ThreadRoot:    ui.NewSignal(""),
		ThreadTurns:   ui.NewSignalFunc([]GroupTurn(nil), nil),
		ThreadList:    ui.NewSignalFunc([]GroupThreadItem(nil), nil),
		GroupMediaRev: ui.NewSignal(0),
		GroupInfo:     ui.NewSignalFunc(map[string]string{}, maps.Equal),
		Board:         ui.NewSignalFunc(GroupBoard{}, nil),
		BoardErr:      ui.NewSignal(""),
		SideOpen:      ui.NewSignal(false),
		SideTab:       ui.NewSignal("members"),
		inFlight:      map[string]bool{},
		onceFor:       map[string]string{},
		drafts:        map[string]*ui.Signal[string]{},
		looks:         map[string]avatar.Look{},
		images:        map[string]map[string]ui.ImageSource{},
		media:         map[string]ui.ImageSource{},
		mediaAsked:    map[string]bool{},
		lookAsked:     map[string]bool{},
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
	app.Client.OnOpen(func() { app.Post(func() { go m.refresh() }) })
	return m
}

func (m *Model) onceToken(key, text string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := key + "\x00" + text
	if v, ok := m.onceFor[k]; ok {
		return v
	}
	m.onceSeq++
	v := "bots-" + strconv.FormatUint(m.onceSeq, 10)
	m.onceFor[k] = v
	return v
}

func (m *Model) clearOnce(key, text string) {
	m.mu.Lock()
	delete(m.onceFor, key+"\x00"+text)
	m.mu.Unlock()
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) toast(kind, msg string) {
	m.post(func() { kit.Toast(m.ctx, kind, msg) })
}

func (m *Model) refresh() {
	if !m.app.IsOpen() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var p Payload
	err := m.do(ctx, "tasks.subscribe", map[string]any{}, &p)
	if err != nil {
		m.post(func() {
			if m.Loaded.Peek() {
				return
			}
			m.LoadErr.Set(kit.ErrorText(err))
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
	go m.fetchLooks(p)
	go m.ensureEngines()
	bot := m.Selected.Peek()
	if bot != "" {
		found := false
		for _, t := range p.Tasks {
			if t.ID == bot && isBot(t) && !t.Archived {
				found = true
				break
			}
		}
		if !found {
			m.Selected.Set("")
		}
	}
}

func (m *Model) fetchLooks(p Payload) {
	var need []string
	m.mu.Lock()
	for _, t := range slices.Concat(p.Tasks, p.Archived) {
		if !isBot(t) {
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
			Look   json.RawMessage   `json:"look"`
			Images map[string]string `json:"images"`
		}
		err := m.do(ctx, "bots.avatar", map[string]any{"taskId": id}, &reply)
		cancel()
		if err != nil {
			continue
		}
		var look avatar.Look
		hasLook := len(reply.Look) > 0 && string(reply.Look) != "null" && json.Unmarshal(reply.Look, &look) == nil
		imgs := map[string]ui.ImageSource{}
		for pose, raw := range reply.Images {
			if src, ok := decodeDataURL(raw); ok {
				imgs[pose] = src
			}
		}
		if !hasLook && len(imgs) == 0 {
			continue
		}
		m.mu.Lock()
		if hasLook {
			m.looks[id] = look
		}
		if len(imgs) > 0 {
			m.images[id] = imgs
		}
		m.mu.Unlock()
		m.post(func() { m.LookRev.Update(func(v int) int { return v + 1 }) })
	}
}

func (m *Model) Look(taskID string) avatar.Look {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.looks[taskID]
}

func (m *Model) ensureEngines() {
	m.mu.Lock()
	if m.engineAsked {
		m.mu.Unlock()
		return
	}
	m.engineAsked = true
	m.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var info EnginesInfo
	if err := m.do(ctx, "bots.engines", map[string]any{}, &info); err != nil {
		m.mu.Lock()
		m.engineAsked = false
		m.mu.Unlock()
		return
	}
	m.post(func() { m.Engines.Set(info) })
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

func (m *Model) setBusy(key string, on bool) {
	m.post(func() {
		m.Busy.Update(func(old map[string]bool) map[string]bool {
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
	})
}

func (m *Model) BusyPeek(key string) bool {
	return m.Busy.Get()[key]
}

func (m *Model) draft(key string) *ui.Signal[string] {
	if s := m.drafts[key]; s != nil {
		return s
	}
	s := ui.NewSignal("")
	m.drafts[key] = s
	return s
}

func (m *Model) Draft(key string) string { return m.draft(key).Peek() }

func (m *Model) SetDraft(key, text string) { m.draft(key).Set(text) }
