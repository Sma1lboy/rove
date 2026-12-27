package bots

import (
	"context"
	"encoding/json"
	"rove-native/internal/kit"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type pnRead[T any] struct {
	val      T
	has      bool
	failed   bool
	err      string
	stale    bool
	inflight bool
}

type pnRoutine struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Tag       string `json:"tag"`
	Enabled   bool   `json:"enabled"`
	NextRunAt string `json:"nextRunAt"`
}

type pnRoutines struct {
	Automations   []pnRoutine       `json:"automations"`
	LastRunStatus map[string]string `json:"lastRunStatus"`
}

type pnHealth struct {
	State string `json:"state"`
	Fault string `json:"fault"`
}

type pnConnRow struct {
	ID        string    `json:"id"`
	Connected bool      `json:"connected"`
	Health    *pnHealth `json:"health"`
	Account   string    `json:"account"`
	BotTaskID string    `json:"botTaskId"`
	BotName   string    `json:"botName"`
}

type pnChat struct {
	Connectors []pnConnRow `json:"connectors"`
}

func (c pnChat) row(id string) *pnConnRow {
	for i := range c.Connectors {
		if c.Connectors[i].ID == id {
			return &c.Connectors[i]
		}
	}
	return nil
}

type pnGithub struct {
	Status *struct {
		Account string `json:"account"`
	} `json:"status"`
}

func (g pnGithub) account() string {
	if g.Status == nil {
		return ""
	}
	return g.Status.Account
}

type pnFiles struct {
	Files map[string]string `json:"files"`
}

type pnOff struct {
	Off []string `json:"off"`
}

type pnModelInfo struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type pnSessionModel struct {
	Engine string        `json:"engine"`
	Model  string        `json:"model"`
	Effort string        `json:"effort"`
	Models []pnModelInfo `json:"models"`
}

type pnEngine struct {
	ID     string               `json:"id"`
	Name   string               `json:"name"`
	Icon   *icons.RawEngineIcon `json:"icon"`
	Models []pnModelInfo        `json:"models"`
}

type pnEngines struct {
	Engines []pnEngine `json:"engines"`
}

type pnTabs struct {
	TabsByTask map[string][]state.Tab `json:"tabsByTask"`
}

type pnBot struct {
	id       string
	routines pnRead[pnRoutines]
	files    pnRead[pnFiles]
	off      pnRead[pnOff]
	tabs     pnRead[pnTabs]
	model    pnRead[pnSessionModel]
	meter    *pnMeter
	meterOK  bool
	meterRun int
	probing  bool
	flipped  map[string]bool
	moved    map[string]*string
	ctxOpen  *ui.Signal[bool]
	stopOpen *ui.Signal[bool]
	hold     pnHold
	gates    pnGateBot
	docs     map[string]*pnDoc
}

type panelState struct {
	m       *Model
	rev     *ui.Signal[int]
	bots    map[string]*pnBot
	chat    pnRead[pnChat]
	hub     pnRead[pnGithub]
	engines pnRead[pnEngines]
	live    map[string]liveSnapshot
	ctx     *ui.Context

	handOpen *ui.Signal[bool]
	hand     pnHandoff
	handBusy map[string]bool
	skipped  map[string]bool

	conv map[string]*pnConv
}

var panelStates sync.Map

func panelFor(m *Model) *panelState {
	if v, ok := panelStates.Load(m); ok {
		return v.(*panelState)
	}
	p := &panelState{
		m:        m,
		rev:      ui.NewSignal(0),
		bots:     map[string]*pnBot{},
		live:     map[string]liveSnapshot{},
		handOpen: ui.NewSignal(false),
		handBusy: map[string]bool{},
		skipped:  map[string]bool{},
		conv:     map[string]*pnConv{},
	}
	v, _ := panelStates.LoadOrStore(m, p)
	return v.(*panelState)
}

func (p *panelState) bot(id string) *pnBot {
	b := p.bots[id]
	if b == nil {
		b = &pnBot{
			id:       id,
			flipped:  map[string]bool{},
			moved:    map[string]*string{},
			ctxOpen:  ui.NewSignal(false),
			stopOpen: ui.NewSignal(false),
			docs:     map[string]*pnDoc{},
		}
		p.bots[id] = b
	}
	return b
}

func (p *panelState) bump() { p.rev.Update(func(v int) int { return v + 1 }) }

func (p *panelState) key(parts ...any) string {
	p.rev.Get()
	raw, _ := json.Marshal(parts)
	return string(raw)
}

func pnLoad[T any](p *panelState, r *pnRead[T], op string, args any, done func()) {
	if r.inflight {
		return
	}
	r.inflight = true
	r.stale = r.has
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var out T
		err := p.m.do(ctx, op, args, &out)
		p.m.post(func() {
			r.inflight = false
			r.stale = false
			if err != nil {
				r.failed, r.err = true, kit.ErrorText(err)
			} else {
				r.val, r.has, r.failed, r.err = out, true, false, ""
			}
			p.bump()
			if done != nil {
				done()
			}
		})
	}()
}

func (p *panelState) loadRoutines(id string) {
	b := p.bot(id)
	pnLoad(p, &b.routines, "bots.routines", map[string]any{"taskId": id}, func() {
		for rid, on := range b.flipped {
			for _, r := range b.routines.val.Automations {
				if r.ID == rid && r.Enabled == on {
					delete(b.flipped, rid)
				}
			}
		}
	})
}

func (p *panelState) loadFiles(id string) {
	pnLoad(p, &p.bot(id).files, "bots.files", map[string]any{"taskId": id}, nil)
}

func (p *panelState) loadChat() {
	pnLoad(p, &p.chat, "connectors.chat", map[string]any{}, nil)
}

func (p *panelState) loadHub() {
	pnLoad(p, &p.hub, "github.status", map[string]any{}, nil)
}

func (p *panelState) loadAll(id, tab string) {
	b := p.bot(id)
	p.loadRoutines(id)
	p.loadFiles(id)
	p.loadChat()
	p.loadHub()
	pnLoad(p, &b.off, "bots.avatar", map[string]any{"taskId": id}, nil)
	pnLoad(p, &b.tabs, "tasks.tabs", map[string]any{"taskIds": []string{id}}, func() {
		p.loadRuntime(id)
		p.loadContext(id)
	})
	pnLoad(p, &p.engines, "engines.list", map[string]any{"all": true}, nil)
}

func (p *panelState) engineTab(id string) string {
	for _, t := range p.bot(id).tabs.val.TabsByTask[id] {
		if t.Kind == "engine" {
			return t.ID
		}
	}
	return "tab-1"
}

func (p *panelState) engineTabName(id string) string {
	tab := p.engineTab(id)
	for _, t := range p.bot(id).tabs.val.TabsByTask[id] {
		if t.ID == tab {
			return t.EngineName
		}
	}
	return ""
}

func (p *panelState) loadRuntime(id string) {
	b := p.bot(id)
	pnLoad(p, &b.model, "session.model", map[string]any{"taskId": id, "tabId": p.engineTab(id)}, nil)
}

func (p *panelState) botTask(id string) (Task, bool) {
	pl := p.m.Payload.Peek()
	for _, t := range pl.Tasks {
		if t.ID == id && isBot(t) {
			return t, true
		}
	}
	return Task{}, false
}

func (p *panelState) panelBotID(selected string) string {
	pl := p.m.Payload.Peek()
	for _, t := range pl.Tasks {
		if t.ID != selected {
			continue
		}
		if isBot(t) {
			return t.ID
		}
		if isConversation(t) {
			return t.ParentTaskID
		}
	}
	return ""
}
