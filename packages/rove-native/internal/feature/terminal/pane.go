package terminal

import (
	"context"
	"runtime"
	"slices"
	"sync"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/ui"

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
	s      *tabSession
	focus  func() bool

	Phase        *ui.Signal[Phase]
	Notice       *ui.Signal[Notice]
	Tail         *ui.Signal[[]string]
	Held         *ui.Signal[Held]
	Term         *ui.Signal[*myterm.Terminal]
	EngineExited *ui.Signal[bool]

	palette   theme.Palette
	ready     bool
	needRev   int
	focusNext bool
	shown     string
	gen       int
	seqTail   int
	closed    bool
	termEl    ui.Element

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

func newPane(app *state.App, taskID, tabID string, focus func() bool) *pane {
	m := managerFor(app)
	phase := PhaseLoading
	if taskID == "" {
		phase = PhaseIdle
	} else if tabID == "" {
		phase = PhaseEmpty
	}
	p := &pane{
		m:            m,
		app:          app,
		taskID:       taskID,
		tabID:        tabID,
		focus:        focus,
		Phase:        ui.NewSignal(phase),
		Notice:       ui.NewSignal(Notice{}),
		Tail:         ui.NewSignalFunc([]string(nil), slices.Equal),
		Held:         ui.NewSignal(Held{}),
		Term:         ui.NewSignal[*myterm.Terminal](nil),
		EngineExited: ui.NewSignal(false),
		palette:      app.Palette.Peek(),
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

func View(app *state.App, taskID, tabID string, focus ...func() bool) {
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	var f func() bool
	if len(focus) > 0 {
		f = focus[0]
	}
	p := newPane(app, taskID, tabID, f)
	ui.OnCleanup(p.close)
	ui.Watch(app.Palette.Get, func(pal, _ theme.Palette) { p.setPalette(pal) })
	if p.s != nil && tabID != "" {
		ui.WatchFunc(func() paneSnap { return p.snapshot() }, func(snap, _ paneSnap) { p.apply(snap) }, snapEqual)
		p.s.refresh(false)
	}
	p.build(app)
}

func Focus(app *state.App, taskID, tabID string) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	p := m.pane(taskID, tabID)
	if p == nil || p.currentActive() == nil {
		return false
	}
	if p.focusTerm() {
		return true
	}
	app.Post(func() { p.focusTerm() })
	return true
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
	if p.closed || p.s == nil {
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
	p.EngineExited.Set(tab.EngineAlive != nil && !*tab.EngineAlive)
	if a := p.currentActive(); a != nil {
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
		if tab.Alive != nil && !*tab.Alive && p.Phase.Peek() == PhaseEnded {
			return
		}
		if tab.Alive == nil && p.Phase.Peek() == PhaseNotLive {
			return
		}
	}
	p.teardownTerm()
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
	if p.s != nil {
		if tab, ok := p.s.find(p.tabID); ok {
			p.showNotLive(tab)
			return
		}
	}
	p.shown = ""
	p.Tail.Set(nil)
	p.Notice.Set(Notice{Kind: NoticeNotLive, Retry: true})
	p.Phase.Set(PhaseNotLive)
}

func (p *pane) fetchTail(seq int) {
	if !p.app.IsOpen() || p.taskID == "" || p.tabID == "" {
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
			if p.closed || seq != p.seqTail || tabID != p.tabID {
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
	d := newDock(p.m, p, gen, p.taskID, tab.ID, colorHex(p.palette.Ink), colorHex(p.palette.Paper))
	opts := myterm.Options{
		Conn:          d,
		ResizeByConn:  true,
		NoExitMessage: true,
		Theme:         terminalTheme(p.palette),
		Font: myterm.Font{
			Family:     "JetBrains Mono, JetBrainsMonoNL Nerd Font, Menlo, monospace",
			Size:       15,
			LineHeight: 1.15,
		},
		Padding: myterm.Padding{X: -1, Y: -1},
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
	p.m.addDock(d)
	a := &active{term: term, dock: d}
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
	}
	_ = a.term.Close()
	p.shown = ""
}

func (p *pane) close() {
	if p.closed {
		return
	}
	p.closed = true
	p.m.removePane(p)
	p.teardownTerm()
	if p.s != nil {
		p.s.release()
		p.s = nil
	}
}

func (p *pane) setAlive(alive bool) {
	if p.s != nil {
		p.s.setAlive(p.tabID, alive)
	}
}

func (p *pane) finishAttach(d *dock, epoch int, res attachReply, err error, applied attachApplied) {
	if p.closed {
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
		switch apiCode(err) {
		case "NOT_CONNECTED":
			return
		case "TAB_NOT_LIVE":
			p.teardownTerm()
			p.showNotLiveByID()
		default:
			p.Phase.Set(PhaseError)
			p.Notice.Set(Notice{Kind: NoticeAttachFailed, Message: errorText(err), Retry: true, Error: true})
		}
		return
	}
	if !applied.applied {
		if res.Alive && res.Stream != "" {
			p.m.detach(res.Stream)
		}
		return
	}
	if applied.ended {
		p.setAlive(false)
		p.Held.Set(Held{})
		p.Phase.Set(PhaseEnded)
		p.noticeExited(applied.code)
		return
	}
	if !res.Alive {
		p.setAlive(false)
		if res.Restored {
			p.Phase.Set(PhaseRestored)
			p.Notice.Set(Notice{Kind: NoticeRestored})
		} else {
			p.Phase.Set(PhaseEnded)
			p.Notice.Set(Notice{Kind: NoticeExitedNoCode})
		}
		return
	}
	p.setAlive(true)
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
	if p.closed {
		return
	}
	a := p.currentActive()
	if a == nil || a.dock != d {
		return
	}
	p.setAlive(false)
	p.Held.Set(Held{})
	p.Phase.Set(PhaseEnded)
	p.noticeExited(code)
}

func (p *pane) parkHeld(d *dock, text string) {
	if p.closed || text == "" {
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

func (p *pane) reattachDock(d *dock) {
	if p.closed {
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
	if p.closed || p.s == nil {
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
	if p.closed {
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
	p.palette = pal
	a := p.currentActive()
	if a == nil {
		return
	}
	a.term.SetTheme(terminalTheme(pal), nil)
	a.dock.setColors(colorHex(pal.Ink), colorHex(pal.Paper))
}
