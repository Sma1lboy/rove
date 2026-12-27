package workspace

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Split pane reminders, ported from rove-web split/split-attention.ts.

type alertKind int

const (
	alertNone alertKind = iota
	alertPermission
	alertError
	alertRateLimited
	alertCompleted
)

type paneInput struct {
	focused     bool
	kind        string
	reason      string
	state       string
	since       float64
	autoResumes bool
	att         alertKind
	attAt       float64
}

type paneMem struct {
	lastRunning bool
	alert       alertKind
	since       float64
	episode     alertEpisode
	seen        alertEpisode
	epoch       int
}

type alertEpisode struct {
	kind  alertKind
	since float64
}

func attentionKind(a state.Attention) alertKind {
	switch a.State {
	case "permission_needed", "decision_needed":
		return alertPermission
	case "error":
		return alertError
	case "rate_limited":
		return alertRateLimited
	case "turn_complete":
		if a.Unread {
			return alertCompleted
		}
	}
	return alertNone
}

func liveAlert(in paneInput) alertEpisode {
	or := func(a, b float64) float64 {
		if a != 0 {
			return a
		}
		return b
	}
	live := alertEpisode{since: or(in.since, in.attAt)}
	switch {
	case in.state == "permission_needed" || in.kind == "needs-input":
		live.kind = alertPermission
	case in.state == "error" || in.reason == "error":
		live.kind = alertError
	case in.state == "rate_limited" || in.reason == "rate_limited":
		live.kind = alertError
		if in.autoResumes {
			live.kind = alertRateLimited
		}
	case in.kind == "unseen":
		live.kind = alertCompleted
	}
	if in.att != alertNone {
		at := alertEpisode{in.att, or(in.attAt, in.since)}
		if live.kind == alertNone || at.kind < live.kind || at.kind == live.kind && at.since < live.since {
			return at
		}
	}
	if live.kind == alertNone {
		return alertEpisode{}
	}
	return live
}

func reconcilePane(mem paneMem, in paneInput, now float64) paneMem {
	live := liveAlert(in)
	running := in.kind == "running" || in.state == "running"
	idle := in.kind == "idle" || in.state == "idle" && in.kind != "running" && in.kind != "busy"
	cleared := paneMem{seen: mem.seen, epoch: mem.epoch}
	switch {
	case in.focused:
		cleared.lastRunning = running
		if live.kind != alertNone {
			cleared.seen = live
		} else if running {
			cleared.seen = alertEpisode{}
		}
		return cleared
	case live.kind != alertNone:
		if mem.seen == live {
			return cleared
		}
		same := mem.alert != alertNone && mem.episode == live
		next := paneMem{alert: live.kind, since: live.since, episode: live, epoch: mem.epoch}
		if !same {
			next.epoch++
		}
		if next.since == 0 {
			next.since = now
			if same {
				next.since = mem.since
			}
		}
		return next
	case running:
		return paneMem{lastRunning: true, epoch: mem.epoch}
	case idle && mem.lastRunning:
		since := in.since
		if since == 0 {
			since = now
		}
		return paneMem{alert: alertCompleted, since: since, epoch: mem.epoch + 1}
	case !idle && in.kind == "busy":
		return cleared
	case mem.alert == alertCompleted:
		mem.lastRunning = false
		return mem
	}
	return cleared
}

func (m *Model) paneInput(ts *taskState, tabID, leaf string) paneInput {
	var in paneInput
	tab, ok := m.tabNow(ts, tabID)
	if !ok {
		return in
	}
	in.focused = m.leafActive(ts, tabID, leaf)
	own := leafOwn(tab, leaf)

	payload := m.app.Payload.Get()
	var st state.TabStatus
	found := false
	for _, t := range payload.Tasks {
		if t.ID == ts.taskID {
			st, found = t.TabStatus[tabID]
			break
		}
	}
	if !found && tab.Status != nil {
		st = state.TabStatus{Kind: tab.Status.Kind, Pane: tab.Status.Pane, State: tab.Status.State, Reason: tab.Status.Reason, Since: tab.Status.Since, AutoResumes: tab.Status.AutoResumes}
		found = true
	}
	if found && (st.Pane == leaf || st.Pane == "" && own) {
		in.kind, in.reason, in.state, in.since, in.autoResumes = st.Kind, st.Reason, st.State, st.Since, st.AutoResumes
	}

	// A row naming this pane wins; the leaf holding the engine also takes the tab's and the task's rows.
	best := [3]alertEpisode{}
	for _, a := range payload.Attention {
		kind := attentionKind(a)
		if kind == alertNone || a.TaskID != ts.taskID {
			continue
		}
		slot := -1
		switch {
		case a.TabID == tabID && a.Pane == leaf:
			slot = 0
		case own && a.TabID == tabID && a.Pane == "":
			slot = 1
		case own && a.TabID == "" && a.Pane == "" && tab.Kind == "engine":
			slot = 2
		}
		if slot >= 0 && (best[slot].kind == alertNone || kind < best[slot].kind || kind == best[slot].kind && a.At < best[slot].since) {
			best[slot] = alertEpisode{kind, a.At}
		}
	}
	for _, b := range best {
		if b.kind != alertNone {
			in.att, in.attAt = b.kind, b.since
			break
		}
	}
	return in
}

// watchAlert keeps the pane's reminder up to date while the pane is on screen.
func (m *Model) watchAlert(ts *taskState, tabID, leaf string) *ui.Signal[paneMem] {
	key := ts.taskID + "::" + tabID + "::" + leaf
	out := ui.NewSignal(m.alerts[key])
	apply := func(in paneInput) {
		next := reconcilePane(m.alerts[key], in, float64(time.Now().UnixMilli()))
		m.alerts[key] = next
		out.Set(next)
	}
	ui.Watch(func() paneInput { return m.paneInput(ts, tabID, leaf) }, func(in, _ paneInput) { apply(in) })
	return out
}

// JumpPaneAlert focuses the most urgent reminding pane of the tab on screen.
func JumpPaneAlert(app *state.App) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	ts := m.currentTask()
	if ts == nil {
		return false
	}
	tab, ok := m.selected(ts)
	if !ok || !tab.IsSplit() {
		return false
	}
	var best paneMem
	bestLeaf := ""
	for _, leaf := range tab.Leaves() {
		mem := m.alerts[ts.taskID+"::"+tab.ID+"::"+leaf.ID]
		if mem.alert != alertNone && (bestLeaf == "" || mem.alert < best.alert || mem.alert == best.alert && mem.since < best.since) {
			best, bestLeaf = mem, leaf.ID
		}
	}
	if bestLeaf == "" {
		return false
	}
	m.setLeaf(ts, tab, bestLeaf)
	return true
}

func alertTone(p theme.Palette, k alertKind) s.Color {
	switch k {
	case alertError:
		return p.Error
	case alertCompleted:
		return p.Accent
	}
	return p.Warning
}

func alertLabel(k alertKind) string {
	switch k {
	case alertPermission:
		return i18n.T("workspace.alertNeeds")
	case alertError:
		return i18n.T("workspace.alertError")
	case alertRateLimited:
		return i18n.T("workspace.alertRate")
	case alertCompleted:
		return i18n.T("workspace.alertDone")
	}
	return ""
}

func alertIcon(k alertKind) string {
	switch k {
	case alertPermission:
		return "question-mark"
	case alertError:
		return "alert-triangle"
	case alertRateLimited:
		return "history"
	}
	return "check"
}

// alertRing draws the ring and the one-shot wash over a pane; neither takes clicks.
func alertRing(app *state.App, alert *ui.Signal[paneMem], radius int) {
	through := func(float32, float32, ui.Rect) bool { return false }
	ui.DynamicOn(func() int {
		a := alert.Get()
		if a.alert == alertNone {
			return 0
		}
		return a.epoch
	}, func(epoch int) {
		if epoch == 0 {
			return
		}
		over := []s.Attr{s.Position(s.Absolute), s.Left(0), s.Right(0), s.Top(0), s.Bottom(0), s.Radius(radius)}
		fade := ui.Animation{Duration: 760 * time.Millisecond}
		v := ui.NewAnimated(1, fade)
		v.Animate(0, fade)
		ui.Box().HitTest(through).Style(over...).Style(
			s.Opacity(func() float32 { return v.Get() }),
			s.Background(func() s.Color { return alertTone(app.Palette.Get(), alert.Get().alert).Alpha(0.11) }),
		)
		ui.Box().HitTest(through).Style(over...).Style(
			s.BorderWidth(1),
			s.BorderColor(func() s.Color {
				k := alert.Get().alert
				c := alertTone(app.Palette.Get(), k)
				if k == alertCompleted {
					return c.Alpha(0.3)
				}
				return c
			}),
		)
	})
}

// alertMark is the pill the pane's name turns into while it reminds.
func alertMark(app *state.App, alert *ui.Signal[paneMem]) {
	ui.DynamicOn(func() alertKind { return alert.Get().alert }, func(k alertKind) {
		if k == alertNone {
			return
		}
		icons.Icon(alertIcon(k)).Label(func() string { return alertLabel(k) }).Style(
			s.Width(12), s.Height(12), s.NoShrink(true),
			s.TextColor(func() s.Color { return alertTone(app.Palette.Get(), k) }),
		)
	})
}
