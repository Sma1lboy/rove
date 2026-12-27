package terminal

import (
	"runtime"
	"strings"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
)

func (p *pane) openTabLive(tab Tab) {
	p.gen++
	gen := p.gen
	d := newDock(p.m, p, gen, p.taskID, tab.ID, p.leaf, colorHex(p.palette.Ink), colorHex(p.palette.Paper))
	a := &active{dock: d, cursor: cursorOf(p.app.Prefs.Peek())}
	opts := myterm.Options{
		Conn:          d,
		ResizeByConn:  true,
		NoExitMessage: true,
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
			if mods == ui.Ctrl && key == ui.KeyC && a.term != nil {
				if text := a.term.Selection().Text; strings.TrimSpace(text) != "" {
					ui.Current().WriteClipboard(text)
					a.term.ClearSelection()
					return true
				}
			}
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
