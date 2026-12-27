package bots

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func pnGlyph(app *state.App, st *Status, box float32) {
	color := func(p theme.Palette) s.Color {
		kind := ""
		if st != nil {
			kind = st.Kind
		}
		switch kind {
		case "running", "busy":
			return p.Accent
		case "needs-input":
			return p.Warning
		case "attention":
			if st.Reason == "restored" || st.Reason == "rate_limited" && st.AutoResumes {
				return p.Warning
			}
			return p.Error
		case "unseen":
			return p.Success
		}
		return p.LineActive
	}
	ui.Box().Style(s.Width(box), s.Height(box), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		ui.Box().Style(s.Width(6), s.Height(6), s.Radius(3), s.Background(pnColor(app, color)))
	})
}

func pnRowStatus(row Task) *Status {
	if row.Status == "error" && (row.RowStatus == nil || row.RowStatus.Kind != "attention") && !isRunning(row) {
		return &Status{Kind: "attention", Reason: "error"}
	}
	return row.RowStatus
}

func pnOpenTask(app *state.App, id string) { app.Select(id) }

func pnWorkerRow(app *state.App, row Task, muted bool) {
	sz := kit.Type(app)
	label, warning, bad := pnErrorBadge(row)
	pr := pnWorkerPR(row)
	reported := muted && pr == 0 && row.Report != nil
	pnRowButton(app, "botpanel-worker:"+row.ID, row.Name(), func() { pnOpenTask(app, row.ID) }, []s.Attr{s.Width(s.Fill)}, func(hover *ui.Signal[bool]) {
		pnGlyph(app, pnRowStatus(row), 14)
		ink := pnInk
		if muted {
			ink = pnMuted
		}
		pnLine(app, row.Name(), sz.Body, ink, s.Grow(1)).Tooltip(row.Name())
		if bad || pr != 0 || reported {
			ui.Row().Style(s.Gap(8), s.NoShrink(true)).Children(func() {
				if bad {
					c := pnError
					if warning {
						c = pnWarning
					}
					pnText(app, label, sz.Meta, c)
				}
				if pr != 0 {
					pnText(app, fmt.Sprintf("#%d", pr), sz.Meta, pnSubtle)
				}
				if reported {
					pnText(app, i18n.T("botpanel.workerReported"), sz.Meta, pnSubtle)
				}
			})
		}
	})
}

func pnWhen(app *state.App, iso string) {
	sz := kit.Type(app)
	at, ok := pnParseTime(iso)
	if !ok {
		return
	}
	now := time.Now()
	ui.Column().Style(s.NoShrink(true), s.Align(s.End)).Tooltip(at.Format("2006-01-02 15:04")).Children(func() {
		pnText(app, at.Format("15:04"), sz.Meta, pnSubtle)
		if at.Format("20060102") != now.Format("20060102") {
			pnText(app, pnDay(at, now), sz.Meta, pnSubtle)
		}
	})
}

func pnFinishedRow(app *state.App, row Task) {
	if row.Report == nil {
		return
	}
	sz := kit.Type(app)
	pnRowButton(app, "botpanel-finished:"+row.ID, row.Name(), func() { pnOpenTask(app, row.ID) }, []s.Attr{s.Width(s.Fill)}, func(*ui.Signal[bool]) {
		pnGlyph(app, pnRowStatus(row), 14)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Padding(2, 0)).Children(func() {
			pnLine(app, row.Name(), sz.Body, pnInk).Tooltip(row.Name())
			pnLine(app, row.Report.Summary, sz.Meta, pnMuted).Tooltip(row.Report.Summary)
		})
		pnWhen(app, row.Report.At)
	})
}

func (p *panelState) workers(id string, now time.Time) (Task, pnWorkers) {
	bot, _ := p.botTask(id)
	pl := p.m.Payload.Peek()
	return bot, pnSplit(bot, pl.Tasks, pl.Gates, now)
}

func pnWorking(app *state.App, p *panelState, id string) {
	sz := kit.Type(app)
	b := p.bot(id)
	ui.DynamicOn(func() string {
		p.m.Payload.Get()
		bot, w := p.workers(id, time.Now())
		visible, ids, _ := b.hold.step(w, time.Now())
		return p.key(p.working(id), p.step(id), visible, ids, w.finished, w.stopped, bot.RowStatus, b.stopOpen.Get())
	}, func(string) {
		now := time.Now()
		bot, w := p.workers(id, now)
		visible, ids, next := b.hold.step(w, now)
		working := p.working(id)
		if !next.IsZero() {
			if c := ui.Current(); c != nil {
				ui.OnCleanup(c.After(time.Until(next)+10*time.Millisecond, p.bump))
			}
		}
		stopped := pnWithout(w.stopped, ids)
		finished := pnWithout(w.finished, ids)
		pnSection(app, i18n.T("botpanel.doing"), 0, func() {
			if working {
				step := p.step(id)
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.MinHeight(24), s.Align(s.Center)).Children(func() {
					st := bot.RowStatus
					if st == nil || st.Kind != "running" {
						st = &Status{Kind: "running"}
					}
					pnGlyph(app, st, 14)
					pnLine(app, step, sz.Body, pnInk, s.Grow(1)).Tooltip(step)
				})
			}
			for _, row := range visible {
				fade := ui.NewAnimated(1, ui.Snappy)
				if _, fresh := b.hold.fresh[row.ID]; fresh {
					fade.Jump(0)
					fade.Set(1)
				}
				ui.Box().Style(s.Width(s.Fill), s.Opacity(func() float32 { return fade.Get() })).Children(func() {
					pnWorkerRow(app, row, false)
				})
			}
			if len(visible) == 0 && !working && len(finished) == 0 {
				pnEmpty(app, i18n.T("botpanel.doingEmpty"))
			}
			for _, row := range finished {
				pnFinishedRow(app, row)
			}
			if len(stopped) > 0 {
				pnStopped(app, b, stopped, working || len(visible) > 0)
			}
		})
	})
}

func pnWithout(rows []Task, ids map[string]bool) []Task {
	var out []Task
	for _, r := range rows {
		if !ids[r.ID] {
			out = append(out, r)
		}
	}
	return out
}

func pnStopped(app *state.App, b *pnBot, rows []Task, more bool) {
	sz := kit.Type(app)
	n := len(rows)
	var label string
	switch {
	case more && n == 1:
		label = i18n.T("botpanel.stoppedMoreOne")
	case more:
		label = fmt.Sprintf(i18n.T("botpanel.stoppedMore"), n)
	case n == 1:
		label = i18n.T("botpanel.stoppedOne")
	default:
		label = fmt.Sprintf(i18n.T("botpanel.stopped"), n)
	}
	open := b.stopOpen.Peek()
	pnFold(app, "botpanel-stopped", label, open, func() { b.stopOpen.Set(!b.stopOpen.Peek()) }, sz.Meta)
	if open {
		ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(4)).Children(func() {
			for _, row := range rows {
				pnWorkerRow(app, row, true)
			}
		})
	}
}

func pnFold(app *state.App, key, label string, open bool, toggle func(), size func() float32) {
	pnRowButton(app, key, label, toggle, []s.Attr{s.Width(s.Fill)}, func(hover *ui.Signal[bool]) {
		color := pnColor(app, func(p theme.Palette) s.Color {
			if hover.Get() {
				return p.Ink
			}
			return p.Subtle
		})
		icon := "chevron-right"
		if open {
			icon = "chevron-down"
		}
		ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			icons.Icon(icon).Style(s.Width(12), s.Height(12), s.TextColor(color))
		})
		ui.Text(label).Style(s.FontSize(size), s.SingleLine(true), s.MinWidth(0), s.Grow(1), s.TextColor(color))
	})
}
