package terminal

import (
	"time"

	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/kit"
)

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
	return tabdata.Same(a.tab, b.tab)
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

func engineExited(tab Tab) bool {
	if tab.Alive != nil && !*tab.Alive {
		return false
	}
	dead := tab.Kind == "engine" && tab.Status != nil && tab.Status.Reason == "dead"
	known := tab.EngineAlive != nil && !*tab.EngineAlive &&
		tab.Exit != nil && tab.Exit.Failure != nil && tab.Exit.Failure.Cause != "unknown"
	return dead || known
}

func (p *pane) applyTab(tab Tab) {
	mainLeaf := p.leaf == ""
	p.TabKind.Set(tab.Kind)
	var failure *StartFailure
	if tab.Exit != nil {
		failure = tab.Exit.Failure
	}
	p.Failure.Set(failure)
	code := noExitCode
	if tab.Exit != nil && tab.Exit.Code != nil {
		code = *tab.Exit.Code
	}
	p.ExitCode.Set(code)
	var rate float64
	if tab.Kind == "engine" && tab.Status != nil && tab.Status.Reason == "rate_limited" {
		rate = tab.Status.Since
		if rate == 0 {
			rate = 1
		}
	}
	p.RateLimited.Set(rate)
	if mainLeaf {
		p.EngineExited.Set(engineExited(tab))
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
	kit.Go(p.app, 10*time.Second, "output.read", map[string]any{
		"taskId": taskID,
		"tab":    tabID,
		"source": "terminal",
		"limit":  200,
	}, func(read tailReply, err error) {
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
}
