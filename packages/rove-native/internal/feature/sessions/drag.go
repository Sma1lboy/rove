package sessions

import (
	"cmp"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// dragState previews a drag: from's block sits where over's is until the daemon answers.
type dragState struct {
	from, over string
	dropped    bool
}

type railDrag struct{ key string }

func rowRank(it Item) int {
	if it.Kind == KindGroup {
		return 0
	}
	return it.Depth
}

// blockEnd is the index after items[i] and every row under it.
func blockEnd(items []Item, i int) int {
	end := i + 1
	for end < len(items) && rowRank(items[end]) > rowRank(items[i]) {
		end++
	}
	return end
}

func itemIndex(items []Item, key string) int {
	return slices.IndexFunc(items, func(it Item) bool { return it.Key == key })
}

// moveBlock puts from's block before to's when moving up, after it when moving down.
func moveBlock(items []Item, from, to int) []Item {
	block := slices.Clone(items[from:blockEnd(items, from)])
	at := to
	if to > from {
		at = blockEnd(items, to) - len(block)
	}
	out := slices.Delete(slices.Clone(items), from, from+len(block))
	out = slices.Insert(out, at, block...)
	first := true
	for i := range out {
		if out[i].Kind != KindGroup {
			continue
		}
		out[i].Top, out[i].Height = 16, 40
		if first {
			out[i].Top, out[i].Height = 8, 32
			first = false
		}
	}
	return out
}

func (r *rail) latest() bool { return modesFor(r.app).group == GroupLatest }

func (r *rail) draggable(it Item) bool {
	mode := modesFor(r.app)
	if r.searching.Peek() || mode.group == GroupState {
		return false
	}
	if it.Kind == KindGroup {
		return mode.group == GroupProject && it.Repo != "" && !it.Ungrouped && !it.Bots && !strings.HasPrefix(it.Repo, "ssh://") &&
			mode.sort != SortRecent && mode.sort != SortActivity && mode.sort != SortName
	}
	if it.Kind != KindTask || it.Level != 1 {
		return false
	}
	task, ok := findTask(r.app, it.ID)
	if !ok || task.Machine != nil {
		return false
	}
	if mode.group == GroupLatest {
		return task.Pinned
	}
	return task.Connector == "bot" || task.Pinned || mode.sort == SortDefault
}

// dropTarget resolves the row under the pointer to the block the dragged one may trade places with.
func (r *rail) dropTarget(items []Item, from, over int) (int, bool) {
	src := items[from]
	if src.Kind == KindGroup {
		to := itemIndex(items, "g:"+items[over].Group)
		return to, to >= 0 && to != from && r.draggable(items[to])
	}
	for over >= 0 && items[over].Kind != KindGroup && (items[over].Kind != KindTask || items[over].Level > 1) {
		over--
	}
	if over < 0 || over == from || items[over].Kind != KindTask {
		return 0, false
	}
	a, okA := findTask(r.app, src.ID)
	b, okB := findTask(r.app, items[over].ID)
	if !okA || !okB || b.Machine != nil {
		return 0, false
	}
	if a.Connector == "bot" || b.Connector == "bot" {
		return over, a.Connector == b.Connector
	}
	return over, a.Repo == b.Repo && a.Pinned == b.Pinned
}

// preview moves the dragged block to where it would land.
func (r *rail) preview(items []Item) []Item {
	d := r.drag.Get()
	if d.over == "" {
		return items
	}
	from, to := itemIndex(items, d.from), itemIndex(items, d.over)
	if from < 0 || to < 0 {
		return items
	}
	return moveBlock(items, from, to)
}

func pinRank(pins []string, id string) int {
	if i := slices.Index(pins, id); i >= 0 {
		return i
	}
	return len(pins)
}

// pinned reorders the pinned blocks, which lead the latest view, by the saved pin list.
func (r *rail) pinned(items []Item) []Item {
	pins := r.pins.Get()
	if !r.latest() || len(pins) == 0 {
		return items
	}
	var blocks [][]Item
	rest := 0
	for rest < len(items) && items[rest].Kind == KindTask && items[rest].Level == 1 {
		if t, ok := findTask(r.app, items[rest].ID); !ok || !t.Pinned {
			break
		}
		end := blockEnd(items, rest)
		blocks = append(blocks, items[rest:end])
		rest = end
	}
	slices.SortStableFunc(blocks, func(a, b []Item) int { return cmp.Compare(pinRank(pins, a[0].ID), pinRank(pins, b[0].ID)) })
	out := make([]Item, 0, len(items))
	for _, b := range blocks {
		out = append(out, b...)
	}
	return append(out, items[rest:]...)
}

func (r *rail) dragOver(key string, v *railDrag) {
	d := r.drag.Peek()
	if d.dropped {
		return
	}
	// Sides are read off the order without the preview, so a previewed row does not flip its own.
	items := r.base()
	from, over := itemIndex(items, v.key), itemIndex(items, key)
	next := dragState{from: v.key}
	switch {
	case from < 0 || over < 0:
	case over >= from && over < blockEnd(items, from):
		next.over = d.over
	default:
		if to, ok := r.dropTarget(items, from, over); ok {
			next.over = items[to].Key
		}
	}
	r.drag.Set(next)
}

func (r *rail) dropDrag(v *railDrag) {
	d := r.drag.Peek()
	if d.over == "" || d.from != v.key {
		r.drag.Set(dragState{})
		return
	}
	items := r.base()
	from, to := itemIndex(items, d.from), itemIndex(items, d.over)
	if from < 0 || to < 0 {
		r.drag.Set(dragState{})
		return
	}
	d.dropped = true
	r.drag.Set(d)
	r.commitMove(items[from], items[to], to < from)
	// The daemon's next task list replaces the preview; this covers a reply that changes nothing.
	r.ctx.After(5*time.Second, func() { r.drag.Set(dragState{}) })
}

func (r *rail) moveFailed(err error) {
	r.app.Post(func() {
		r.drag.Set(dragState{})
		toast(r.app, "error", fill("sessions.moveFailed", "error", kit.ErrorText(err)))
	})
}

func (r *rail) request(op string, args map[string]any, times int) {
	go func() {
		for range times {
			if err := kit.Call(r.app, 20*time.Second, op, args, nil); err != nil {
				r.moveFailed(err)
				return
			}
		}
	}()
}

func side(before bool) string {
	if before {
		return "before"
	}
	return "after"
}

func (r *rail) commitMove(from, to Item, before bool) {
	if from.Kind == KindGroup {
		r.request("project.move", map[string]any{"repo": from.Repo, "target": to.Repo, "side": side(before)}, 1)
		return
	}
	a, _ := findTask(r.app, from.ID)
	b, _ := findTask(r.app, to.ID)
	switch {
	case r.latest():
		r.placePin(a.ID, b.ID, before)
	case a.Connector == "bot":
		r.request("project.move", map[string]any{"repo": a.Repo, "target": b.Repo, "side": side(before)}, 1)
	default:
		ids := siblingOrder(r.app, func(t state.Task) bool {
			return t.Connector != "bot" && t.Repo == a.Repo && t.Pinned == a.Pinned && t.ParentTaskID == a.ParentTaskID
		})
		steps := slices.Index(ids, b.ID) - slices.Index(ids, a.ID)
		direction := "down"
		if steps < 0 {
			direction, steps = "up", -steps
		}
		r.request("task.move", map[string]any{"taskId": a.ID, "direction": direction}, steps)
	}
}

// siblingOrder lists the matching live sessions in the daemon's manual order.
func siblingOrder(app *state.App, keep func(state.Task) bool) []string {
	var rows []state.Task
	for _, t := range app.Payload.Peek().Tasks {
		if !t.Routine && !t.Deleting && keep(t) {
			rows = append(rows, t)
		}
	}
	slices.SortStableFunc(rows, func(a, b state.Task) int { return compareOrder(a.Row(), b.Row()) })
	ids := make([]string, len(rows))
	for i, t := range rows {
		ids[i] = t.ID
	}
	return ids
}

func (r *rail) placePin(fromID, toID string, before bool) {
	pins := r.pins.Peek()
	ids := siblingOrder(r.app, func(t state.Task) bool { return t.Pinned })
	live := slices.Clone(ids)
	slices.SortStableFunc(ids, func(a, b string) int { return cmp.Compare(pinRank(pins, a), pinRank(pins, b)) })
	ids = slices.DeleteFunc(ids, func(id string) bool { return id == fromID })
	at := slices.Index(ids, toID)
	if at < 0 {
		r.drag.Set(dragState{})
		return
	}
	if !before {
		at++
	}
	next := slices.Insert(ids, at, fromID)
	for _, id := range pins {
		if !slices.Contains(next, id) && slices.Contains(live, id) {
			next = append(next, id)
		}
	}
	r.pins.Set(next)
	go func() {
		if err := kit.Call(r.app, 15*time.Second, "prefs.set", map[string]any{"key": "railPins", "value": next}, nil); err != nil {
			r.app.Post(func() { r.pins.Set(pins) })
			r.moveFailed(err)
		}
	}()
}

// dragRow makes el a drag source when the row may move, and a drop place for one that does.
func (r *rail) dragRow(el ui.Element, it Item) {
	el.DragFrom(func() any {
		if !r.draggable(it) {
			return nil
		}
		return &railDrag{key: it.Key}
	}).DragLook(s.Opacity(0)).OnDragging(func(on bool) {
		if d := r.drag.Peek(); on {
			r.drag.Set(dragState{from: it.Key})
		} else if !d.dropped {
			r.drag.Set(dragState{})
		}
	})
	el.OnDragMove(func(v *railDrag, _ ui.Point) { r.dragOver(it.Key, v) })
	el.OnDrop(func(v *railDrag, _ ui.Point) { r.dropDrag(v) })
}

// lifted is whether the row belongs to the block being dragged or picked up by move mode.
func (r *rail) lifted(key string) bool {
	if r.moving.Get() && r.cursor.Get() == key {
		return true
	}
	return r.drag.Get().from == key
}

func (r *rail) dimmed(key string) float32 {
	if d := r.drag.Get(); d.from != "" && !d.dropped && d.from != key {
		return 0.45
	}
	return 1
}

func (r *rail) setMove(on bool) {
	if on {
		if mode := modesFor(r.app); mode.sort != SortDefault || mode.group != GroupProject {
			r.change(SortDefault, GroupProject)
			toast(r.app, "", i18n.Peek("sessions.reorderSwitched"))
		}
		if r.searching.Peek() {
			r.closeSearch()
		}
		stops := r.stops()
		r.keyed.Set(true)
		r.moveTo(stops, r.at(stops))
	}
	r.moving.Set(on)
}

func (r *rail) moveChip() {
	chipRow(r.app, i18n.T("sessions.moveChip"), func() {
		chipNote(r.app, func() string { return i18n.T("sessions.moveHint") })
	})
}

// moveRow is one keyboard step: bots trade places as workspaces, sessions inside their own.
func (r *rail) moveRow(taskID string, delta int) {
	task, ok := findTask(r.app, taskID)
	if !ok || task.Machine != nil {
		return
	}
	if task.Connector != "bot" {
		direction := "up"
		if delta > 0 {
			direction = "down"
		}
		r.request("task.move", map[string]any{"taskId": taskID, "direction": direction}, 1)
		return
	}
	ids := siblingOrder(r.app, func(t state.Task) bool { return t.Connector == "bot" })
	next := slices.Index(ids, taskID) + delta
	if next < 0 || next >= len(ids) {
		return
	}
	if other, ok := findTask(r.app, ids[next]); ok {
		r.request("project.move", map[string]any{"repo": task.Repo, "target": other.Repo, "side": side(delta < 0)}, 1)
	}
}
