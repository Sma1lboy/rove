package bots

import (
	"context"
	"rove-native/internal/kit"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
)

const chatLatestSeq = 9007199254740991

const (
	chatKeptGroups = 30
	chatThinPages  = 10
)

type chatHeld struct {
	turns  map[int]GroupTurn
	oldest int
	ready  bool
}

type chatPeek struct {
	Ref   string
	Turns []GroupTurn
	Older bool
	Newer bool
}

type chatState struct {
	rev *ui.Signal[int]

	held    map[string]*chatHeld
	order   []string
	threads map[string]GroupThread
	loading map[string]bool

	fresh   string
	gone    string
	readErr string
	filled  int
	peek    *chatPeek
	peekRun int
	flash   string
	menuKey string

	replies map[string]*GroupQuote
	files   map[string][]*chatFile
	failed  map[string]string
	sending map[string]bool
	editing string
	menuOff string
	menuAt  int

	offerOff map[string]map[int]bool
	sideHide bool

	follow   *chatFollowUp
	hand     chatHandForm
	handOpen *ui.Signal[bool]
	upOpen   *ui.Signal[bool]

	threadCount map[string]int
	threadSeq   int

	dragOver   bool
	focusKey   string
	sideWanted bool
	fileSeq    int
}

var chatStates = map[*Model]*chatState{}

func chatOf(m *Model) *chatState {
	c := chatStates[m]
	if c == nil {
		c = &chatState{
			rev: ui.NewSignal(0), held: map[string]*chatHeld{}, threads: map[string]GroupThread{}, loading: map[string]bool{},
			replies: map[string]*GroupQuote{}, files: map[string][]*chatFile{}, failed: map[string]string{}, sending: map[string]bool{},
			offerOff: map[string]map[int]bool{}, handOpen: ui.NewSignal(false), upOpen: ui.NewSignal(false),
		}
		chatStates[m] = c
	}
	return c
}

func (c *chatState) bump()                { c.rev.Set(c.rev.Peek() + 1) }
func (c *chatState) track()               { c.rev.Get() }
func (c *chatState) stale(id string) bool { return c.fresh != id }

func (c *chatState) group(id string) *chatHeld {
	h := c.held[id]
	if h == nil {
		h = &chatHeld{turns: map[int]GroupTurn{}}
		c.held[id] = h
		c.order = append(c.order, id)
		if len(c.order) > chatKeptGroups {
			old := c.order[0]
			c.order = c.order[1:]
			delete(c.held, old)
			delete(c.threads, old)
		}
	}
	return h
}

func (h *chatHeld) sorted() []GroupTurn {
	out := make([]GroupTurn, 0, len(h.turns))
	for _, t := range h.turns {
		out = append(out, t)
	}
	slices.SortFunc(out, func(a, b GroupTurn) int { return a.Seq - b.Seq })
	return out
}

func (m *Model) chatPublish(id string) {
	c := chatOf(m)
	if h := c.held[id]; h != nil && h.ready && m.GroupID.Peek() == id {
		m.History.Set(h.sorted())
		m.syncTurns()
	}
	c.bump()
}

func (m *Model) chatOpen(id string) {
	c := chatOf(m)
	c.fresh, c.gone, c.readErr, c.peek, c.flash, c.filled, c.dragOver = "", "", "", nil, "", 0, false
	c.peekRun++
	c.threadCount, c.threadSeq = nil, 0
	if c.sideWanted {
		m.SideOpen.Set(true)
	}
	if th, ok := c.threads[id]; ok {
		setThreadIfChanged(m, th)
	}
	m.chatPublish(id)
}

func (m *Model) chatReadOK(id string, th GroupThread) {
	c := chatOf(m)
	if m.GroupID.Peek() != id {
		return
	}
	c.threads[id] = th
	changed := c.fresh != id || c.readErr != "" || c.gone != ""
	c.fresh, c.readErr, c.gone = id, "", ""
	m.chatLoadThreads(id, th)
	if changed {
		c.bump()
	}
}

func (m *Model) chatReadFailed(id string, err error) {
	c := chatOf(m)
	if m.GroupID.Peek() != id {
		return
	}
	text := kit.ErrorText(err)
	if strings.Contains(text, "Unknown group") {
		c.gone = id
		delete(c.held, id)
		delete(c.threads, id)
		m.Thread.Set(GroupThread{})
		m.History.Set(nil)
		m.Turns.Set(nil)
		m.refreshGroups()
	} else {
		c.readErr = text
	}
	if c.fresh == id {
		c.fresh = ""
	}
	c.bump()
}

func (m *Model) chatLatest(th GroupThread) {
	id, turn := th.Group.ID, th.Turn
	if id == "" || id != m.GroupID.Peek() {
		return
	}
	if turn == nil {
		m.chatOf().bump()
		return
	}
	c := chatOf(m)
	h := c.group(id)
	h.turns[turn.Seq] = *turn
	if h.oldest == 0 {
		h.oldest = turn.Seq
	}
	m.chatPublish(id)
	if turn.Took != nil {
		m.chatLoad(id, turn.Seq)
	} else if h.ready && turn.Seq > 1 {
		_, prev := h.turns[turn.Seq-1]
		gap := !prev
		for seq, t := range h.turns {
			if seq < turn.Seq && groupBusy(&t) {
				gap = true
			}
		}
		if gap {
			m.chatLoad(id, turn.Seq)
		}
	}
}

func (m *Model) chatOf() *chatState { return chatOf(m) }

func chatMerge(h *chatHeld, got []GroupTurn, before, live int) {
	if len(got) == 0 {
		if before != chatLatestSeq {
			h.oldest = 1
		}
		return
	}
	first := got[0].Seq
	older := false
	for seq := range h.turns {
		if seq < first {
			older = true
		}
	}
	_, prev := h.turns[first-1]
	joins := prev || !older
	if !joins {
		for seq := range h.turns {
			if seq < first {
				delete(h.turns, seq)
			}
		}
	}
	for _, t := range got {
		if _, ok := h.turns[t.Seq]; t.Seq != live || !ok {
			h.turns[t.Seq] = t
		}
	}
	if joins && h.oldest > 0 {
		h.oldest = min(h.oldest, first)
	} else {
		h.oldest = first
	}
}

func (m *Model) chatLoad(id string, before int) {
	c := chatOf(m)
	if c.loading[id] {
		return
	}
	c.loading[id] = true
	c.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Turns []GroupTurn `json:"turns"`
		}
		err := m.do(ctx, "bots.groupHistory", map[string]any{"id": id, "before": before}, &reply)
		m.post(func() {
			delete(c.loading, id)
			h := c.group(id)
			live := 0
			if th := m.Thread.Peek(); th.Turn != nil {
				live = th.Turn.Seq
			}
			if err == nil {
				chatMerge(h, reply.Turns, before, live)
			}
			h.ready = true
			m.chatPublish(id)
			if err == nil {
				m.chatFillThin(id)
			}
		})
	}()
}

func (m *Model) chatFillThin(id string) {
	c := chatOf(m)
	h := c.held[id]
	if h == nil || m.GroupID.Peek() != id || m.Thread.Peek().Turn == nil || h.oldest <= 1 || c.filled >= chatThinPages {
		return
	}
	count := 0
	for _, t := range h.turns {
		if t.Thread == "" {
			count++
		}
	}
	if count >= 3 {
		return
	}
	c.filled++
	m.chatLoad(id, h.oldest)
}

func (c *chatState) more(id string) bool {
	h := c.held[id]
	return h != nil && h.ready && h.oldest > 1
}

func (m *Model) chatOlder(id string) {
	c := chatOf(m)
	if c.peek != nil {
		m.chatPeekMore(id, true)
		return
	}
	if h := c.held[id]; h != nil && h.oldest > 1 {
		m.chatLoad(id, h.oldest)
	}
}

func (m *Model) chatLoadThreads(id string, th GroupThread) {
	c := chatOf(m)
	cue := 0
	if th.Turn != nil && th.Turn.Thread != "" {
		cue = th.Turn.Seq
	}
	if c.threadCount != nil && cue <= c.threadSeq {
		return
	}
	c.threadSeq = cue
	if c.threadCount == nil {
		c.threadCount = map[string]int{}
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Threads []GroupThreadItem `json:"threads"`
		}
		if err := m.do(ctx, "bots.groupThreads", map[string]any{"id": id}, &reply); err != nil {
			return
		}
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			for _, t := range reply.Threads {
				c.threadCount[t.Root] = t.Count
			}
			m.ThreadList.Set(reply.Threads)
			c.bump()
		})
	}()
}

type chatFound int

const (
	chatShownPeek chatFound = iota
	chatMissing
	chatFailedPeek
	chatInThread
)

func (m *Model) chatPeekOpen(id, ref string, done func(chatFound, string)) {
	c := chatOf(m)
	c.peekRun++
	mine := c.peekRun
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var got GroupAround
		err := m.do(ctx, "bots.groupAround", map[string]any{"id": id, "ref": ref}, &got)
		m.post(func() {
			if c.peekRun != mine || m.GroupID.Peek() != id {
				return
			}
			switch {
			case err != nil:
				if code := kit.ErrorText(err); strings.Contains(code, "NOT_FOUND") || strings.Contains(code, "BAD_ARGS") || strings.Contains(strings.ToLower(code), "not found") {
					done(chatMissing, "")
				} else {
					done(chatFailedPeek, "")
				}
			case got.Thread != "":
				done(chatInThread, got.Thread)
			default:
				c.peek = &chatPeek{Ref: ref, Turns: got.Turns, Older: got.Older, Newer: got.Newer}
				c.bump()
				done(chatShownPeek, "")
			}
		})
	}()
}

func (m *Model) chatPeekMore(id string, older bool) {
	c := chatOf(m)
	p := c.peek
	if p == nil || len(p.Turns) == 0 || c.loading["peek:"+id] {
		return
	}
	key := "after"
	edge := p.Turns[len(p.Turns)-1].Seq
	if older {
		key, edge = "before", p.Turns[0].Seq
	}
	mine := c.peekRun
	c.loading["peek:"+id] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var got GroupAround
		err := m.do(ctx, "bots.groupAround", map[string]any{"id": id, key: edge}, &got)
		m.post(func() {
			delete(c.loading, "peek:"+id)
			if err != nil || c.peekRun != mine || c.peek == nil {
				return
			}
			if older {
				c.peek.Turns, c.peek.Older = append(got.Turns, c.peek.Turns...), got.Older
			} else {
				c.peek.Turns, c.peek.Newer = append(c.peek.Turns, got.Turns...), got.Newer
			}
			c.bump()
		})
	}()
}

func (m *Model) chatPeekClose() {
	c := chatOf(m)
	c.peekRun++
	c.peek = nil
	c.bump()
}

func (m *Model) chatShownTurns(id string) []GroupTurn {
	c := chatOf(m)
	th := m.Thread.Peek()
	h := c.held[id]
	if h == nil || !h.ready {
		return nil
	}
	stale := c.stale(id)
	var main []GroupTurn
	for _, t := range h.sorted() {
		if t.Thread == "" {
			if stale && groupBusy(&t) {
				t.Replies = slices.DeleteFunc(slices.Clone(t.Replies), func(r GroupReply) bool { return r.State == "pending" })
			}
			main = append(main, chatWithRunAsks(t, th.Runs))
		}
	}
	p := c.peek
	if p == nil {
		return main
	}
	if p.Newer || len(main) == 0 {
		return p.Turns
	}
	first := main[0].Seq
	out := slices.DeleteFunc(slices.Clone(p.Turns), func(t GroupTurn) bool { return t.Seq >= first })
	return append(out, main...)
}
