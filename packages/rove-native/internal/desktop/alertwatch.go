package desktop

import (
	"fmt"
	"slices"
	"time"

	"rove-native/internal/state"
)

const doneHold = 1500 * time.Millisecond

const (
	alertDone  = "done"
	alertInput = "needs_input"
	alertError = "error"
)

type alert struct {
	taskID string
	kind   string
	ask    *state.Attention
}

type alertWatch struct {
	states map[string]string
	seen   map[string]bool
	met    map[string]bool
	asking map[string]bool
	heard  map[string]float64
	held   map[string]*time.Timer
	after  func(time.Duration, func()) *time.Timer
}

func newAlertWatch(after func(time.Duration, func()) *time.Timer) *alertWatch {
	return &alertWatch{
		seen: map[string]bool{}, met: map[string]bool{}, asking: map[string]bool{},
		heard: map[string]float64{}, held: map[string]*time.Timer{}, after: after,
	}
}

func alertKind(activity string) string {
	switch activity {
	case "permission_needed":
		return alertInput
	case "error", "rate_limited", "dead":
		return alertError
	case "turn_complete":
		return alertDone
	}
	return ""
}

func midTurn(activity string) bool { return activity == "running" || activity == "permission_needed" }

func askKey(a state.Attention) string {
	key := a.EpisodeKey
	if key == "" {
		key = a.TaskID + ":" + a.State
	}
	return fmt.Sprintf("%s:%.0f", key, a.At)
}

func (w *alertWatch) next(tasks []state.Task, episodes []state.Attention, emit func(alert)) {
	before := w.states
	states := map[string]string{}
	since := map[string]float64{}
	far := map[string]*state.Machine{}
	for _, t := range tasks {
		if t.Archived || t.Deleting {
			continue
		}
		states[t.ID] = ""
		if t.Activity != nil {
			states[t.ID], since[t.ID] = t.Activity.State, t.Activity.Since
		}
		if t.Machine != nil {
			far[t.ID] = t.Machine
			if t.Machine.Stale {
				states[t.ID] = before[t.ID]
			}
		}
	}
	firstLook := func(id string) bool {
		m := far[id]
		return m != nil && !w.met[m.ID]
	}
	asks := slices.DeleteFunc(slices.Clone(episodes), func(a state.Attention) bool {
		_, known := states[a.TaskID]
		return !known || a.Later || (a.State != "decision_needed" && a.State != "report_missing")
	})
	open := map[string]bool{}
	for _, a := range asks {
		open[a.TaskID] = true
	}
	for id := range w.asking {
		if !open[id] || (states[id] == "running" && !midTurn(before[id])) {
			delete(w.asking, id)
		}
	}
	asked := map[string]bool{}
	for _, a := range asks {
		if before == nil || w.seen[askKey(a)] || firstLook(a.TaskID) {
			continue
		}
		w.asking[a.TaskID] = true
		w.drop(a.TaskID)
		if asked[a.TaskID] {
			continue
		}
		asked[a.TaskID] = true
		emit(alert{taskID: a.TaskID, kind: alertInput, ask: &a})
	}
	for id, now := range states {
		kind := alertKind(now)
		if was, ok := before[id]; before == nil || (ok && was == now) || kind == "" || firstLook(id) {
			continue
		}
		at, timed := since[id]
		heard, told := w.heard[id]
		if (before[id] == "" || before[id] == "idle") && timed && told && at <= heard {
			continue
		}
		switch {
		case kind == alertDone:
			w.hold(id, emit)
		case kind != alertInput || !asked[id]:
			emit(alert{taskID: id, kind: kind})
		}
	}
	for id, now := range states {
		if before != nil && alertKind(now) == "" {
			continue
		}
		latest, ok := w.heard[id]
		if at, timed := since[id]; timed && (!ok || at > latest) {
			latest, ok = at, true
		}
		for _, item := range episodes {
			if item.TaskID == id && (!ok || item.At > latest) {
				latest, ok = item.At, true
			}
		}
		if ok {
			w.heard[id] = latest
		}
	}
	w.states = states
	met := map[string]bool{}
	for _, m := range far {
		if !m.Stale || w.met[m.ID] {
			met[m.ID] = true
		}
	}
	w.met = met
	w.seen = map[string]bool{}
	for _, a := range asks {
		w.seen[askKey(a)] = true
	}
}

func (w *alertWatch) drop(taskID string) {
	if timer := w.held[taskID]; timer != nil {
		timer.Stop()
		delete(w.held, taskID)
	}
}

func (w *alertWatch) hold(taskID string, emit func(alert)) {
	if w.asking[taskID] {
		return
	}
	w.drop(taskID)
	var timer *time.Timer
	timer = w.after(doneHold, func() {
		if w.held[taskID] != timer {
			return
		}
		delete(w.held, taskID)
		emit(alert{taskID: taskID, kind: alertDone})
	})
	w.held[taskID] = timer
}
