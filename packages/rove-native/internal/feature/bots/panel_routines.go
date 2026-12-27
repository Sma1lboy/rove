package bots

import (
	"context"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature/routines"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const pnBotRoutineTag = "bot"

func pnRoutineName(r pnRoutine) string {
	if r.Tag == pnBotRoutineTag {
		return i18n.T("botpanel.checkins")
	}
	return r.Name
}

func pnRoutineIssue(status string) string {
	switch status {
	case "script_failed":
		return i18n.T("botpanel.scriptFailed")
	case "dispatch_failed":
		return i18n.T("botpanel.dispatchFailed")
	case "skipped_unavailable":
		return i18n.T("botpanel.unavailable")
	}
	return ""
}

func (p *panelState) routineOn(b *pnBot, r pnRoutine) bool {
	if on, ok := b.flipped[r.ID]; ok {
		return on
	}
	return r.Enabled
}

func (p *panelState) setRoutine(id, rid string, on bool) {
	b := p.bot(id)
	key := "routine:" + rid
	if !p.m.claim(key) {
		return
	}
	b.flipped[rid] = on
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := p.m.do(ctx, "routine.setEnabled", map[string]any{"id": rid, "enabled": on}, nil)
		p.m.post(func() {
			p.m.release(key)
			if err != nil {
				delete(b.flipped, rid)
				kit.Toast(p.ctx, "error", kit.ErrorText(err))
				p.bump()
			}
			b.routines.inflight = false
			p.loadRoutines(id)
		})
	}()
}

func pnOpenRoutines(app *state.App, id string) {
	if id != "" {
		routines.Focus(app, id)
	}
	app.Page.Set("routines")
}

func (p *panelState) newRoutine(app *state.App, id string) {
	for _, t := range p.m.Payload.Peek().Tasks {
		if t.ID == id {
			routines.NewForTask(app, t.Repo, id, p.engineTab(id))
			return
		}
	}
}

func pnRoutinesSection(app *state.App, p *panelState, id string) {
	b := p.bot(id)
	ui.DynamicOn(func() string {
		return p.key(b.routines.val, b.routines.has, b.routines.failed, b.routines.stale, b.flipped)
	}, func(string) {
		list := b.routines.val.Automations
		now := time.Now()
		width := float32(64)
		for _, r := range list {
			if at, ok := pnParseTime(r.NextRunAt); ok && p.routineOn(b, r) && at.Sub(now) >= 24*time.Hour {
				width = 120
			}
		}
		pnSection(app, i18n.T("botpanel.next"), 0, func() {
			if !b.routines.has {
				pnPending(app, &b.routines, "botpanel-routines-retry", 2, func() { p.loadRoutines(id) })
			} else {
				ui.Column().Style(s.Width(s.Fill), s.Gap(4), pnDim(b.routines.stale)).Children(func() {
					if len(list) == 0 {
						pnEmpty(app, i18n.T("botpanel.nextEmpty"))
					}
					for _, r := range list {
						pnRoutineRow(app, p, id, r, width, now)
					}
				})
			}
			pnLink(app, "botpanel-new-routine", i18n.T("botpanel.newRoutine"), func() { p.newRoutine(app, id) }, "add")
		})
	})
}

func pnRoutineRow(app *state.App, p *panelState, id string, r pnRoutine, width float32, now time.Time) {
	sz := kit.Type(app)
	b := p.bot(id)
	on := p.routineOn(b, r)
	when := i18n.T("botpanel.onEvent")
	if !on {
		when = i18n.T("botpanel.off")
	} else if at, ok := pnParseTime(r.NextRunAt); ok {
		when = pnNextLabel(at, now)
	}
	name := pnRoutineName(r)
	issue := pnRoutineIssue(b.routines.val.LastRunStatus[r.ID])
	line := func() {
		pnLine(app, when, sz.Meta, pnMuted, s.MinWidth(width), s.NoShrink(true))
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			pnLine(app, name, sz.Body, pnInk).Tooltip(name)
			if issue != "" {
				pnLine(app, issue, sz.Meta, pnWarning)
			}
		})
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.MinHeight(24)).Children(func() {
		if r.Tag == pnBotRoutineTag {
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center)).Children(line)
		} else {
			pnRowButton(app, "botpanel-routine:"+r.ID, name, func() { pnOpenRoutines(app, r.ID) }, []s.Attr{s.Grow(1)}, func(*ui.Signal[bool]) { line() })
		}
		pnSwitch(app, "botpanel-routine-switch:"+r.ID, name, "", func() bool {
			p.rev.Get()
			return p.routineOn(b, r)
		}, func() { p.setRoutine(id, r.ID, !p.routineOn(b, r)) })
	})
}
