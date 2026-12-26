package terminal

import (
	"context"
	"time"

	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/state"
)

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
		switch tabdata.APICode(err) {
		case "NOT_CONNECTED":
			return
		case "TAB_NOT_LIVE":
			p.teardownTerm()
			p.showNotLiveByID()
		default:
			p.Phase.Set(PhaseError)
			p.Notice.Set(Notice{Kind: NoticeAttachFailed, Message: tabdata.ErrorText(err), Retry: true, Error: true})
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
		p.exitLive()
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
	if a == nil || a.dock != d || p.resetting {
		return
	}
	p.exitLive()
	p.Held.Set(Held{})
	p.Phase.Set(PhaseEnded)
	p.noticeExited(code)
}

// exitLive follows the original when a running PTY ends: a split closes that
// pane, an unsplit shell closes its tab, an unsplit engine stays with its notice.

func (p *pane) exitLive() {
	var tab Tab
	found := false
	if p.s != nil {
		tab, found = p.s.find(p.tabID)
	}
	switch {
	case p.leaf != "" || found && tab.IsSplit():
		leaf := p.leaf
		if leaf == "" {
			leaf = "leaf-1"
		}
		p.exited = true
		p.closeAfterExit("tab.split", map[string]any{"taskId": p.taskID, "tabId": p.tabID, "action": "close", "leafId": leaf})
	default:
		p.setAlive(false)
		if found && tab.Kind != "engine" {
			p.closeAfterExit("tab.close", map[string]any{"taskId": p.taskID, "tabId": p.tabID})
		}
	}
}

func (p *pane) closeAfterExit(op string, args map[string]any) {
	if p.taskID == "" || p.tabID == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := p.m.do(ctx, op, args, nil); err != nil {
			p.m.dispatch(func() {
				if !p.closed {
					p.Notice.Set(Notice{Kind: NoticeCloseFailed, Message: tabdata.ErrorText(err), Error: true})
				}
			})
		}
	}()
}

// SetResetting keeps a reset's killed PTY from being read as the pane exiting.

func SetResetting(app *state.App, taskID, tabID, leafID string, on bool) {
	if m := managerIf(app); m != nil {
		if p := m.activePane(taskID, tabID, leafID); p != nil {
			p.resetting = on
		}
	}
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
				p.Notice.Set(Notice{Kind: NoticeReopenFailed, Message: tabdata.ErrorText(err), Error: true})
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
