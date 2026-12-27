package terminal

import (
	"context"
	"runtime"
	"slices"
	"sync"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type active struct {
	term *myterm.Terminal
	dock *dock
}

type pane struct {
	m      *manager
	app    *state.App
	taskID string
	tabID  string
	leaf   string
	key    paneKey
	s      *tabSession
	focus  func() bool

	Phase         *ui.Signal[Phase]
	Notice        *ui.Signal[Notice]
	Tail          *ui.Signal[[]string]
	Held          *ui.Signal[Held]
	Term          *ui.Signal[*myterm.Terminal]
	EngineExited  *ui.Signal[bool]
	SearchOpen    *ui.Signal[bool]
	SearchQuery   *ui.Signal[string]
	SearchStatus  *ui.Signal[myterm.SearchStatus]
	Scrolled      *ui.Signal[int]
	Focused       *ui.Signal[bool]
	Reopening     *ui.Signal[bool]
	TabKind       *ui.Signal[string]
	Failure       *ui.Signal[*StartFailure]
	RateLimited   *ui.Signal[float64]
	RateDismiss   *ui.Signal[float64]
	QuoteSelected *ui.Signal[bool]

	palette     theme.Palette
	ready       bool
	needRev     int
	focusNext   bool
	shown       string
	exited      bool
	gen         int
	seqTail     int
	closed      bool
	parked      bool
	parkedAt    time.Time
	parkTimer   *time.Timer
	scrollTimer *time.Timer
	termEl      ui.Element
	searchEl    ui.Element

	mu     sync.Mutex
	active *active
}

type paneSnap struct {
	rev   int
	gen   int
	err   string
	found bool
	tab   Tab
}

func snapEqual(a, b paneSnap) bool {
	if a.rev != b.rev || a.gen != b.gen || a.err != b.err || a.found != b.found {
		return false
	}
	if !a.found {
		return true
	}
	return sameTab(a.tab, b.tab)
}

func newPane(app *state.App, taskID, tabID, leafID string, focus func() bool) *pane {
	m := managerFor(app)
	phase := PhaseLoading
	if taskID == "" {
		phase = PhaseIdle
	} else if tabID == "" {
		phase = PhaseEmpty
	}
	leaf := normLeaf(leafID)
	p := &pane{
		m:             m,
		app:           app,
		taskID:        taskID,
		tabID:         tabID,
		leaf:          leaf,
		key:           paneKey{taskID, tabID, leaf},
		focus:         focus,
		Phase:         ui.NewSignal(phase),
		Notice:        ui.NewSignal(Notice{}),
		Tail:          ui.NewSignalFunc([]string(nil), slices.Equal),
		Held:          ui.NewSignal(Held{}),
		Term:          ui.NewSignal[*myterm.Terminal](nil),
		EngineExited:  ui.NewSignal(false),
		SearchOpen:    ui.NewSignal(false),
		SearchQuery:   ui.NewSignal(""),
		SearchStatus:  ui.NewSignal(myterm.SearchStatus{}),
		Scrolled:      ui.NewSignal(0),
		Focused:       ui.NewSignal(false),
		Reopening:     ui.NewSignal(false),
		TabKind:       ui.NewSignal(""),
		Failure:       ui.NewSignal[*StartFailure](nil),
		RateLimited:   ui.NewSignal(float64(0)),
		RateDismiss:   ui.NewSignal(float64(0)),
		QuoteSelected: ui.NewSignal(false),
		palette:       app.Palette.Peek(),
	}
	if taskID != "" {
		s := m.session(taskID)
		s.retain()
		p.s = s
		if tabID != "" {
			p.needRev = s.Rev.Peek()
			p.ready = p.needRev > 0
			m.addPane(p)
		}
	}
	return p
}

func acquirePane(m *manager, app *state.App, taskID, tabID, leafID string, focus func() bool) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	if p := m.takeParked(key); p != nil {
		p.focus = focus
		p.termEl = ui.Element{}
		p.searchEl = ui.Element{}
		p.focusNext = focus == nil || focus()
		m.addPane(p)
		return p
	}
	return newPane(app, taskID, tabID, leafID, focus)
}

func View(app *state.App, taskID, tabID string, focus ...func() bool) {
	ViewLeaf(app, taskID, tabID, "", focus...)
}

func ViewLeaf(app *state.App, taskID, tabID, leafID string, focus ...func() bool) {
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	var f func() bool
	if len(focus) > 0 {
		f = focus[0]
	}
	p := acquirePane(managerFor(app), app, taskID, tabID, leafID, f)
	ui.OnCleanup(p.park)
	ui.Watch(app.Palette.Get, func(pal, _ theme.Palette) { p.setPalette(pal) })
	ui.Watch(app.Prefs.Get, func(prefs, _ state.Prefs) { p.setFont(prefs) })
	if p.s != nil && tabID != "" {
		ui.WatchFunc(func() paneSnap { return p.snapshot() }, func(snap, _ paneSnap) { p.apply(snap) }, snapEqual)
		p.s.refresh(false)
	}
	ui.Watch(p.Focused.Get, func(focused, _ bool) {
		if focused && !p.closed && !p.parked {
			p.m.focusEvent(p)
		}
	})
	p.build(app)
}

func Focus(app *state.App, taskID, tabID string) bool {
	return FocusLeaf(app, taskID, tabID, "")
}

func FocusLeaf(app *state.App, taskID, tabID, leafID string) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil || p.currentActive() == nil {
		return false
	}
	if p.focusTerm() {
		return true
	}
	app.Post(func() { p.focusTerm() })
	return true
}

func OpenSearch(app *state.App, taskID, tabID, leafID string) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil || p.currentActive() == nil {
		return false
	}
	if p.SearchOpen.Peek() {
		p.closeSearch()
		return true
	}
	p.SearchOpen.Set(true)
	if p.SearchQuery.Peek() != "" {
		if term := p.Term.Peek(); term != nil {
			term.Search(p.SearchQuery.Peek())
		}
	}
	if p.searchEl.Valid() {
		p.searchEl.Focus()
	} else {
		app.Post(func() { p.focusSearch() })
	}
	return true
}

func (p *pane) focusSearch() {
	if !p.closed && !p.parked && p.SearchOpen.Peek() && p.searchEl.Valid() {
		p.searchEl.Focus()
	}
}

func (p *pane) closeSearch() {
	if term := p.Term.Peek(); term != nil {
		term.EndSearch()
	}
	p.SearchOpen.Set(false)
	p.SearchStatus.Set(myterm.SearchStatus{})
	if p.parked || p.closed {
		return
	}
	if p.focusTerm() {
		return
	}
	p.app.Post(func() { p.focusTerm() })
}

func (p *pane) focusTerm() bool {
	el := p.termEl
	if !el.Valid() {
		return false
	}
	el.Focus()
	return true
}

func (p *pane) snapshot() paneSnap {
	s := p.s
	snap := paneSnap{rev: s.Rev.Get(), gen: s.Gen.Get(), err: s.Err.Get()}
	for _, t := range s.Tabs.Get() {
		if t.ID == p.tabID {
			snap.found = true
			snap.tab = t
			break
		}
	}
	return snap
}

func (p *pane) apply(snap paneSnap) {
	if p.closed || p.s == nil || p.parked {
		return
	}
	if !p.ready {
		if snap.rev > p.needRev {
			p.ready = true
		} else if snap.err != "" {
			p.showTabsFailed(snap.err)
			return
		} else {
			if p.Term.Peek() == nil {
				p.Phase.Set(PhaseLoading)
			}
			return
		}
	}
	if !snap.found {
		p.teardownTerm()
		p.shown = ""
		p.Tail.Set(nil)
		p.Notice.Set(Notice{Kind: NoticeNotLive, Retry: true})
		p.Phase.Set(PhaseNotLive)
		return
	}
	p.applyTab(snap.tab)
}

func (p *pane) showTabsFailed(msg string) {
	p.teardownTerm()
	p.shown = ""
	p.Phase.Set(PhaseError)
	p.Notice.Set(Notice{Kind: NoticeTabsFailed, Message: msg, Retry: true, Error: true})
}

func (p *pane) applyTab(tab Tab) {
	mainLeaf := p.leaf == ""
	p.TabKind.Set(tab.Kind)
	var failure *StartFailure
	if tab.Exit != nil {
		failure = tab.Exit.Failure
	}
	p.Failure.Set(failure)
	var rate float64
	if tab.Kind == "engine" && tab.Status != nil && tab.Status.Reason == "rate_limited" {
		rate = tab.Status.Since
		if rate == 0 {
			rate = 1
		}
	}
	p.RateLimited.Set(rate)
	if mainLeaf {
		p.EngineExited.Set(tab.Kind == "engine" && tab.EngineAlive != nil && !*tab.EngineAlive)
	}
	if !mainLeaf && !tab.HasLeaf(p.leaf) {
		p.teardownTerm()
		p.shown = ""
		p.Tail.Set(nil)
		p.Held.Set(Held{})
		p.Notice.Set(Notice{Kind: NoticeNotLive})
		p.Phase.Set(PhaseNotLive)
		return
	}
	if a := p.currentActive(); a != nil {
		if !mainLeaf {
			if p.exited || a.dock.hasScreen() || a.dock.isAttaching() {
				return
			}
			p.Notice.Set(Notice{})
			p.Phase.Set(PhaseConnecting)
			a.dock.startAttach()
			return
		}
		switch {
		case tab.Alive != nil && *tab.Alive:
			if a.dock.isAttachedAlive() {
				return
			}
			if a.dock.isAttaching() {
				return
			}
			p.Notice.Set(Notice{})
			p.Phase.Set(PhaseConnecting)
			a.dock.startAttach()
		case tab.Alive != nil && !*tab.Alive:
			if a.dock.hasScreen() {
				a.dock.markDead()
				p.Held.Set(Held{})
				p.Phase.Set(PhaseEnded)
				if n := p.Notice.Peek(); n.Kind == NoticeNone {
					p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
				}
				return
			}
			p.teardownTerm()
			p.showDead(tab)
		default:
			if a.dock.isAttachedAlive() {
				return
			}
			p.teardownTerm()
			p.showNotLive(tab)
		}
		return
	}
	if tab.ID == p.shown {
		if mainLeaf && tab.Alive != nil && !*tab.Alive && p.Phase.Peek() == PhaseEnded {
			return
		}
		if mainLeaf && tab.Alive == nil && p.Phase.Peek() == PhaseNotLive {
			return
		}
		if !mainLeaf && p.Phase.Peek() == PhaseNotLive {
			return
		}
	}
	p.teardownTerm()
	if !mainLeaf {
		p.openTabLive(tab)
		return
	}
	switch {
	case tab.Alive != nil && *tab.Alive:
		p.openTabLive(tab)
	case tab.Alive != nil && !*tab.Alive:
		p.showDead(tab)
	default:
		p.showNotLive(tab)
	}
}

func (p *pane) showDead(tab Tab) {
	p.shown = tab.ID
	p.Tail.Set(nil)
	p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
	p.Phase.Set(PhaseEnded)
	p.seqTail++
	p.fetchTail(p.seqTail)
}

func (p *pane) showNotLive(tab Tab) {
	p.shown = tab.ID
	p.Tail.Set(nil)
	p.Notice.Set(Notice{Kind: NoticeNotLive, Retry: true})
	p.Phase.Set(PhaseNotLive)
	p.seqTail++
	p.fetchTail(p.seqTail)
}

func (p *pane) showNotLiveByID() {
	if p.leaf == "" {
		if p.s != nil {
			if tab, ok := p.s.find(p.tabID); ok {
				p.showNotLive(tab)
				return
			}
		}
	}
	p.shown = ""
	p.Tail.Set(nil)
	p.Notice.Set(Notice{Kind: NoticeNotLive, Retry: true})
	p.Phase.Set(PhaseNotLive)
}

func (p *pane) fetchTail(seq int) {
	if !p.app.IsOpen() || p.taskID == "" || p.tabID == "" || p.leaf != "" {
		return
	}
	taskID, tabID := p.taskID, p.tabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var read tailReply
		err := p.m.do(ctx, "output.read", map[string]any{
			"taskId": taskID,
			"tab":    tabID,
			"source": "terminal",
			"limit":  200,
		}, &read)
		p.m.dispatch(func() {
			if p.closed || p.parked || seq != p.seqTail || tabID != p.tabID {
				return
			}
			if err != nil || read.Terminal == nil {
				return
			}
			p.Tail.Set(read.Terminal.Tail)
			if p.Phase.Peek() == PhaseEnded {
				if read.Terminal.Exit != nil && read.Terminal.Exit.Code != nil {
					p.Notice.Set(Notice{Kind: NoticeExited, Code: *read.Terminal.Exit.Code})
				} else if n := p.Notice.Peek(); n.Kind == NoticeExited {
					p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
				}
			}
		})
	}()
}

func (p *pane) openTabLive(tab Tab) {
	p.gen++
	gen := p.gen
	d := newDock(p.m, p, gen, p.taskID, tab.ID, p.leaf, colorHex(p.palette.Ink), colorHex(p.palette.Paper))
	a := &active{dock: d}
	opts := myterm.Options{
		Conn:          d,
		ResizeByConn:  true,
		NoExitMessage: true,
		CopyOnSelect:  myterm.CopyOnSelectClipboard,
		Theme:         terminalTheme(p.palette),
		Font:          terminalFont(p.app.Prefs.Peek()),
		Padding:       myterm.Padding{X: -1, Y: -1},
		Scrollback:    terminalScrollback(p.app.Prefs.Peek()),
		Cursor:        terminalCursor(p.app.Prefs.Peek()),
		NoBlink:       !p.app.Prefs.Peek().TermCursorBlink,
		OnSelectionChange: func(st myterm.SelectionState) {
			if p.closed || p.parked {
				return
			}
			p.QuoteSelected.Set(st.Selected && !st.Selecting)
		},
		OnSearch: func(st myterm.SearchStatus) {
			if p.closed || p.parked {
				return
			}
			p.SearchStatus.Set(st)
			p.refreshScrolled(a)
		},
		OnScroll: func(int) bool {
			p.scheduleScrollRefresh(a)
			return false
		},
		OnPaste: func(data transfer.Data) bool {
			took := p.onPaste(data)
			if !took {
				p.app.Post(func() { p.refreshScrolled(a) })
			}
			return took
		},
		OnDrop: p.onDrop,
		OnKey: func(mods ui.Modifiers, key ui.Key) bool {
			if h := p.m.keyHandler(); h != nil && h(mods, key) {
				return true
			}
			p.app.Post(func() { p.refreshScrolled(a) })
			return false
		},
	}
	if runtime.GOOS == "darwin" {
		opts.Keybinds = []myterm.Keybind{{Mods: ui.Super, Key: ui.KeyK, Action: myterm.ActionNone}}
	}
	term, err := myterm.New(opts)
	if err != nil {
		d.shutdown()
		p.Tail.Set(nil)
		p.Phase.Set(PhaseError)
		p.Notice.Set(Notice{Kind: NoticeAttachFailed, Message: err.Error(), Retry: true, Error: true})
		return
	}
	d.term = term
	a.term = term
	p.m.addDock(d)
	p.mu.Lock()
	p.active = a
	p.mu.Unlock()
	p.shown = tab.ID
	p.Tail.Set(nil)
	p.Notice.Set(Notice{})
	p.Phase.Set(PhaseConnecting)
	p.focusNext = p.focus == nil || p.focus()
	p.Term.Set(term)
}

func (p *pane) scheduleScrollRefresh(a *active) {
	p.m.dispatch(func() {
		p.refreshScrolled(a)
		if p.closed || p.parked {
			return
		}
		if p.scrollTimer != nil {
			p.scrollTimer.Stop()
		}
		p.scrollTimer = time.AfterFunc(180*time.Millisecond, func() {
			p.m.dispatch(func() {
				p.scrollTimer = nil
				p.refreshScrolled(a)
			})
		})
	})
}

func (p *pane) refreshScrolled(a *active) {
	if p.closed || p.parked || a == nil || a.term == nil || p.currentActive() != a {
		return
	}
	vp := a.term.Viewport()
	lines := 0
	if !vp.Alt && !vp.AtBottom && vp.Total > vp.Rows {
		lines = max(vp.Total-vp.Rows-vp.Top, 0)
	}
	if p.Scrolled.Peek() != lines {
		p.Scrolled.Set(lines)
	}
}

func (p *pane) currentActive() *active {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.active
}

func (p *pane) teardownTerm() {
	p.mu.Lock()
	a := p.active
	p.active = nil
	p.mu.Unlock()
	p.termEl = ui.Element{}
	p.searchEl = ui.Element{}
	if a == nil {
		return
	}
	key := a.dock.shutdown()
	p.m.removeDock(a.dock)
	if key != "" {
		p.m.detach(key)
	}
	if !p.closed {
		p.Term.Set(nil)
		p.Held.Set(Held{})
		p.SearchOpen.Set(false)
		p.SearchStatus.Set(myterm.SearchStatus{})
		p.Scrolled.Set(0)
	}
	_ = a.term.Close()
	p.shown = ""
}

func (p *pane) close() {
	if p.closed {
		return
	}
	if p.scrollTimer != nil {
		p.scrollTimer.Stop()
		p.scrollTimer = nil
	}
	p.closed = true
	if p.parkTimer != nil {
		p.parkTimer.Stop()
		p.parkTimer = nil
	}
	if p.parked {
		p.parked = false
		p.m.unpark(p)
	}
	p.m.removePane(p)
	p.teardownTerm()
	if p.s != nil {
		p.s.release()
		p.s = nil
	}
}

func (p *pane) park() {
	if p.closed || p.parked {
		return
	}
	if p.m.hasActivePane(p.key, p) {
		p.close()
		return
	}
	p.parked = true
	p.parkedAt = time.Now()
	p.termEl = ui.Element{}
	p.searchEl = ui.Element{}
	if a := p.currentActive(); a != nil {
		if stream := a.dock.park(); stream != "" {
			p.m.detach(stream)
		}
	}
	if p.Held.Peek().Text != "" {
		p.Held.Set(Held{})
	}
	if p.SearchOpen.Peek() {
		p.SearchOpen.Set(false)
		p.SearchStatus.Set(myterm.SearchStatus{})
	}
	p.m.parkPane(p)
}

func (p *pane) setAlive(alive bool) {
	if p.s != nil {
		p.s.setAlive(p.tabID, alive)
	}
}

func (p *pane) finishAttach(d *dock, epoch int, res attachReply, err error, applied attachApplied) {
	if p.closed || p.parked {
		if err == nil && res.Alive && res.Stream != "" {
			p.m.detach(res.Stream)
		}
		return
	}
	a := p.currentActive()
	if a == nil || a.dock != d {
		if err == nil && res.Alive && res.Stream != "" {
			p.m.detach(res.Stream)
		}
		return
	}
	if d.staleEpoch(epoch) {
		if err == nil && res.Alive && res.Stream != "" {
			p.m.detach(res.Stream)
		}
		return
	}
	if err != nil {
		d.attachFailed()
		switch kit.ErrorCode(err) {
		case "NOT_CONNECTED":
			return
		case "TAB_NOT_LIVE":
			p.teardownTerm()
			p.showNotLiveByID()
		default:
			p.Phase.Set(PhaseError)
			p.Notice.Set(Notice{Kind: NoticeAttachFailed, Message: kit.ErrorText(err), Retry: true, Error: true})
		}
		return
	}
	if !applied.applied {
		if res.Alive && res.Stream != "" {
			p.m.detach(res.Stream)
		}
		return
	}
	if applied.retry {
		if res.Stream != "" {
			p.m.detach(res.Stream)
		}
		d.onDisconnected()
		p.Phase.Set(PhaseConnecting)
		d.startAttach()
		return
	}
	if applied.ended {
		if p.leaf == "" {
			p.setAlive(false)
		} else {
			p.exited = true
			p.closeExitedLeaf()
		}
		p.Held.Set(Held{})
		p.Phase.Set(PhaseEnded)
		p.noticeExited(applied.code)
		return
	}
	if !res.Alive {
		if p.leaf != "" {
			p.Phase.Set(PhaseNotLive)
			p.Notice.Set(Notice{Kind: NoticeNotLive, Retry: true})
		} else {
			p.setAlive(false)
			if res.Restored {
				p.Phase.Set(PhaseRestored)
				p.Notice.Set(Notice{Kind: NoticeRestored})
			} else {
				p.Phase.Set(PhaseEnded)
				p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
			}
		}
		return
	}
	if p.leaf == "" {
		p.setAlive(true)
	}
	p.Phase.Set(PhaseLive)
	p.Notice.Set(Notice{})
	d.syncColors()
}

func (p *pane) noticeExited(code *int) {
	if code != nil {
		p.Notice.Set(Notice{Kind: NoticeExited, Code: *code})
	} else {
		p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
	}
}

func (p *pane) finishExit(d *dock, code *int) {
	if p.closed || p.parked {
		return
	}
	a := p.currentActive()
	if a == nil || a.dock != d {
		return
	}
	if p.leaf == "" {
		p.setAlive(false)
	} else {
		p.exited = true
		p.closeExitedLeaf()
	}
	p.Held.Set(Held{})
	p.Phase.Set(PhaseEnded)
	p.noticeExited(code)
}

func (p *pane) closeExitedLeaf() {
	if p.leaf == "" || p.taskID == "" || p.tabID == "" {
		return
	}
	taskID, tabID, leaf := p.taskID, p.tabID, p.leaf
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := p.m.do(ctx, "tab.split", map[string]any{
			"taskId": taskID, "tabId": tabID, "action": "close", "leafId": leaf,
		}, nil)
		if err != nil {
			p.m.dispatch(func() {
				if p.closed {
					return
				}
				p.Notice.Set(Notice{Kind: NoticeCloseFailed, Message: kit.ErrorText(err), Error: true})
			})
		}
	}()
}

func (p *pane) parkHeld(d *dock, text string) {
	if p.closed || p.parked || text == "" {
		return
	}
	a := p.currentActive()
	if a == nil || a.dock != d {
		return
	}
	p.Held.Set(Held{Text: text})
}

func (p *pane) HeldSend() {
	p.Held.Set(Held{})
	if a := p.currentActive(); a != nil {
		a.dock.releaseHeld()
	}
}

func (p *pane) HeldDrop() {
	p.Held.Set(Held{})
	if a := p.currentActive(); a != nil {
		a.dock.discardHeld()
	}
}

func (p *pane) Retry() {
	if p.s == nil || !p.app.IsOpen() {
		return
	}
	p.Notice.Set(Notice{})
	if p.Term.Peek() == nil {
		p.Phase.Set(PhaseLoading)
	}
	p.s.refresh(true)
}

func (p *pane) Reopen() {
	if p.closed || p.parked || !p.app.IsOpen() || p.taskID == "" || p.tabID == "" || p.Reopening.Peek() {
		return
	}
	p.Reopening.Set(true)
	p.Notice.Set(Notice{})
	restart := p.EngineExited.Peek()
	taskID, tabID := p.taskID, p.tabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		args := map[string]any{"taskId": taskID, "tabId": tabID}
		if restart {
			args["restartExited"] = true
		}
		err := p.m.do(ctx, "term.revive", args, nil)
		p.m.dispatch(func() {
			p.Reopening.Set(false)
			if p.closed || p.parked {
				return
			}
			if err != nil {
				p.Notice.Set(Notice{Kind: NoticeReopenFailed, Message: kit.ErrorText(err), Error: true})
				return
			}
			p.exited = false
			if p.Term.Peek() == nil {
				p.Phase.Set(PhaseLoading)
			}
			if p.s != nil {
				p.s.refresh(true)
			}
		})
	}()
}

func ReattachLeaf(app *state.App, taskID, tabID, leafID string) {
	m := managerIf(app)
	if m == nil {
		return
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil {
		return
	}
	a := p.currentActive()
	if a == nil || a.dock == nil {
		return
	}
	app.Post(func() { p.reattachDock(a.dock) })
}

func (p *pane) reattachDock(d *dock) {
	if p.closed || p.parked {
		return
	}
	a := p.currentActive()
	if a == nil || a.dock != d {
		return
	}
	d.onDisconnected()
	p.Phase.Set(PhaseConnecting)
	d.startAttach()
}

func (p *pane) prepareReconnect() {
	if p.closed || p.parked || p.s == nil {
		return
	}
	p.needRev = p.s.Rev.Peek()
	p.ready = false
	p.shown = ""
	if a := p.currentActive(); a != nil {
		a.dock.onDisconnected()
	}
}

func (p *pane) disconnected() {
	if p.closed || p.parked {
		return
	}
	if a := p.currentActive(); a != nil {
		a.dock.onDisconnected()
	}
}

func (p *pane) takeFocus() bool {
	f := p.focusNext
	p.focusNext = false
	return f
}

func (p *pane) setPalette(pal theme.Palette) {
	prev := p.palette
	p.palette = pal
	a := p.currentActive()
	if a == nil {
		return
	}
	a.term.SetTheme(terminalTheme(pal), nil)
	a.dock.setColors(colorHex(pal.Ink), colorHex(pal.Paper))
	if (prev.Ink != pal.Ink || prev.Paper != pal.Paper) && a.dock.needsRecolor() {
		p.reattachDock(a.dock)
	}
}
