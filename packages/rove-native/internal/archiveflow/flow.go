package archiveflow

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type reply struct {
	Changed  []string `json:"changed"`
	Promoted []string `json:"promoted"`
}

type gone struct {
	id          string
	only, adopt []string
}

type opts struct{ force, promote bool }

func find(app *state.App, id string) (state.Task, bool) {
	p := app.Payload.Peek()
	for _, list := range [][]state.Task{p.Tasks, p.Archived} {
		for _, t := range list {
			if t.ID == id {
				return t, true
			}
		}
	}
	return state.Task{}, false
}

func preflight(app *state.App, ids []string, unread []state.Task) []preflightRow {
	if len(ids) == 0 {
		return nil
	}
	var res struct {
		Tasks []preflightRow `json:"tasks"`
	}
	if kit.Call(app, time.Minute, "task.archivePreflight", map[string]any{"taskIds": ids}, &res) != nil {
		res.Tasks = nil
	}
	for _, t := range unread {
		if !slices.ContainsFunc(res.Tasks, func(r preflightRow) bool { return r.TaskID == t.ID }) {
			res.Tasks = append(res.Tasks, preflightRow{TaskID: t.ID, Live: 1, Blocked: "unknown"})
		}
	}
	return res.Tasks
}

func offerUndo(app *state.App, text string, done []gone, open string) {
	ui.Current().AddToast(ui.Toast{
		ID: "archived-" + done[0].id, Title: text, Timeout: 8 * time.Second,
		Action:   i18n.Peek("archive.undo"),
		OnAction: func() { undo(app, done, open) },
	})
}

func undo(app *state.App, done []gone, open string) {
	go func() {
		var failed []string
		for _, g := range done {
			args := map[string]any{"taskId": g.id, "archived": false}
			if len(g.only) > 0 {
				args["only"] = g.only
			}
			if len(g.adopt) > 0 {
				args["adopt"] = g.adopt
			}
			if err := kit.Call(app, time.Minute, "task.archive", args, nil); err != nil {
				failed = append(failed, ErrorText(err))
			}
		}
		app.Post(func() {
			if len(failed) > 0 {
				kit.Toast(ui.Current(), "error", fill("archive.restoreFailed", "error", strings.Join(failed, "\n")))
			}
			if slices.ContainsFunc(done, func(g gone) bool { return g.id == open || slices.Contains(g.only, open) }) && open != "" {
				app.Select(open)
			}
		})
	}()
}

func Restore(app *state.App, ids ...string) {
	key := "restore " + strings.Join(ids, " ")
	if !begin(app, key) {
		return
	}
	titles := make([]string, len(ids))
	for i, id := range ids {
		titles[i] = id
		if t, ok := find(app, id); ok {
			titles[i] = t.Name()
		}
	}
	go func() {
		var restored, failed []string
		for i, id := range ids {
			if err := kit.Call(app, time.Minute, "task.archive", map[string]any{"taskId": id, "archived": false}, nil); err != nil {
				failed = append(failed, titles[i]+": "+ErrorText(err))
			} else {
				restored = append(restored, titles[i])
			}
		}
		app.Post(func() {
			end(app, key)
			if len(restored) > 0 {
				kit.Toast(ui.Current(), "", fill("archive.restored", "title", strings.Join(restored, ", ")))
			}
			if len(failed) > 0 {
				kit.Toast(ui.Current(), "error", fill("archive.restoreFailed", "error", strings.Join(failed, "\n")))
			}
			app.RefreshTasks()
		})
	}()
}

type session struct {
	app             *state.App
	id, title, open string
	done            string
}

func (f session) run(o opts) (func(), error) {
	args := map[string]any{"taskId": f.id, "archived": true}
	if o.force {
		args["force"] = true
	}
	if o.promote {
		args["promote"] = true
	}
	var res reply
	if err := kit.Call(f.app, time.Minute, "task.archive", args, &res); err != nil {
		return nil, err
	}
	return func() {
		text := fill(f.done, "title", f.title)
		if o.promote && res.Promoted == nil {
			kit.Toast(ui.Current(), "", text)
			return
		}
		offerUndo(f.app, text, []gone{{id: f.id, only: res.Changed, adopt: res.Promoted}}, f.open)
	}, nil
}

func (f session) spec(spec Spec, pick func(secondary bool) opts) Spec {
	var done func()
	spec.Run = func(secondary bool) error {
		var err error
		done, err = f.run(pick(secondary))
		return err
	}
	spec.Done = func() { done() }
	spec.ErrText = func(err error) string { return failed("archive.failed", err) }
	if spec.Escalate == nil {
		spec.Escalate = func(err error, secondary bool) *Spec {
			if kit.ErrorCode(err) != "TASK_BUSY" {
				return nil
			}
			o := pick(secondary)
			o.force = true
			next := f.busySpec(nil, o)
			return &next
		}
	}
	return spec
}

func (f session) busySpec(notes []string, o opts) Spec {
	return f.spec(Spec{
		Title:    i18n.Peek("archive.busyTitle"),
		Body:     strings.Join(append([]string{fill("archive.busyBody", "title", f.title)}, notes...), "\n\n"),
		Label:    i18n.Peek("archive.busyConfirm"),
		Danger:   true,
		Escalate: func(error, bool) *Spec { return nil },
	}, func(bool) opts { return o })
}

func (f session) attempt() {
	if !begin(f.app, f.id) {
		return
	}
	go func() {
		done, err := f.run(opts{})
		f.app.Post(func() {
			end(f.app, f.id)
			switch {
			case err == nil:
				done()
			case kit.ErrorCode(err) == "TASK_BUSY":
				Confirm(f.app, f.busySpec(nil, opts{force: true}))
			case kit.Uncertain(err):
				kit.Toast(ui.Current(), "error", ErrorText(err))
			default:
				kit.Toast(ui.Current(), "error", failed("archive.failed", err))
			}
		})
	}()
}

func begin(app *state.App, id string) bool {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if pending[inflight{app, id}] {
		return false
	}
	pending[inflight{app, id}] = true
	return true
}

func end(app *state.App, id string) {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	delete(pending, inflight{app, id})
}

func Open(app *state.App, taskID string) {
	task, ok := find(app, taskID)
	if !ok {
		return
	}
	if task.Archived {
		Restore(app, taskID)
		return
	}
	if !begin(app, taskID) {
		return
	}
	f := session{app: app, id: taskID, title: task.Name(), open: app.Selected.Peek(), done: "archive.done"}
	if task.Connector == "bot" {
		f.done = "archive.botHidden"
	}
	rows := slices.Clone(app.Payload.Peek().Tasks)
	going := Reach(rows, taskID)
	var ids []string
	var alive []state.Task
	for _, t := range going {
		ids = append(ids, t.ID)
		if live(app, t) {
			alive = append(alive, t)
		}
	}
	go func() {
		var machines Machines
		err := kit.Call(app, time.Minute, "machines.list", nil, &machines)
		var checked []preflightRow
		if err == nil && len(alive) > 0 {
			checked = preflight(app, ids, alive)
		}
		app.Post(func() {
			end(app, taskID)
			if err != nil {
				kit.Toast(ui.Current(), "error", failed("archive.failed", err))
				return
			}
			f.ask(machines, rows, going, checked)
		})
	}()
}

func (f session) ask(machines Machines, rows, going []state.Task, checked []preflightRow) {
	for _, box := range machines.Machines {
		if box.Sandbox && box.SandboxOwner == f.id {
			Confirm(f.app, f.spec(Spec{
				Title:  fill("archive.sandboxTitle", "title", f.title),
				Body:   fill("archive.sandboxBody", "machine", box.Alias),
				Label:  i18n.Peek("archive.sandboxConfirm"),
				Danger: true,
			}, func(bool) opts { return opts{} }))
			return
		}
	}
	notes := stopNotes(going, checked)
	blocked := map[string]preflightRow{}
	for _, r := range checked {
		blocked[r.TaskID] = r
	}
	var busy []string
	var children, own []state.Task
	for _, t := range going {
		if r := blocked[t.ID]; r.Blocked != "" {
			busy = append(busy, t.Name()+" · "+why(r.Blocked))
		}
	}
	for _, t := range rows {
		if t.ID == f.id {
			own = append(own, t)
		}
		if t.ParentTaskID == f.id {
			if t.Connector == "bot-chat" {
				own = append(own, t)
			} else {
				children = append(children, t)
			}
		}
	}
	if len(children) == 0 {
		row := blocked[f.id]
		unknown := row.Blocked == "unknown"
		if row.Blocked != "" && !unknown {
			Confirm(f.app, f.busySpec(append([]string{f.title + " · " + why(row.Blocked)}, notes...), opts{force: true}))
			return
		}
		if !row.Lost && !unknown {
			f.attempt()
			return
		}
		head := f.title
		if unknown {
			head += " · " + why("unknown")
		}
		Confirm(f.app, f.spec(Spec{
			Title:  i18n.Peek("archive.askOne"),
			Body:   strings.Join(append([]string{head}, notes...), "\n\n"),
			Label:  i18n.Peek("archive.confirm"),
			Danger: true,
		}, func(bool) opts { return opts{} }))
		return
	}
	all := fill("archive.all", "count", strconv.Itoa(len(going)))
	body := append([]string{i18n.Peek("archive.childrenBody")}, stopNotes(own, checked)...)
	if len(notes) > 0 {
		body = append(body, all+"\n"+strings.Join(notes, "\n"))
	}
	if len(busy) > 0 {
		body = append(body, i18n.Peek("archive.stillBusy")+"\n"+named(busy))
	}
	Confirm(f.app, f.spec(Spec{
		Title:     fill("archive.childrenTitle", "title", f.title, "count", strconv.Itoa(len(children))),
		Body:      strings.Join(body, "\n\n"),
		Label:     i18n.Peek("archive.promote"),
		Secondary: all,
	}, func(secondary bool) opts { return opts{promote: !secondary} }))
}

func OpenMany(app *state.App, ids []string, done func()) {
	if len(ids) == 0 {
		return
	}
	if len(ids) == 1 {
		Open(app, ids[0])
		done()
		return
	}
	if !begin(app, "") {
		return
	}
	p := app.Payload.Peek()
	rows, gates := slices.Clone(p.Tasks), slices.Clone(p.Gates)
	picked := map[string]bool{}
	reach := map[string]bool{}
	for _, id := range ids {
		picked[id] = true
		for _, t := range Reach(rows, id) {
			reach[t.ID] = true
		}
	}
	var checkIDs []string
	var alive []state.Task
	for _, t := range rows {
		if reach[t.ID] {
			checkIDs = append(checkIDs, t.ID)
			if live(app, t) {
				alive = append(alive, t)
			}
		}
	}
	go func() {
		var machines Machines
		err := kit.Call(app, time.Minute, "machines.list", nil, &machines)
		var checked []preflightRow
		if err == nil {
			checked = preflight(app, checkIDs, alive)
		}
		app.Post(func() {
			end(app, "")
			if err != nil {
				kit.Toast(ui.Current(), "error", failed("archive.failed", err))
				return
			}
			owners := map[string]bool{}
			for _, m := range machines.Machines {
				if m.Sandbox {
					owners[m.SandboxOwner] = true
				}
			}
			askMany(app, rows, picked, planMany(rows, gates, owners, picked, checked), checked, done)
		})
	}()
}

func askMany(app *state.App, rows []state.Task, picked map[string]bool, plan manyPlan, checked []preflightRow, done func()) {
	var skipped, mine, along []string
	for _, t := range rows {
		if picked[t.ID] && plan.blocked[t.ID] != "" {
			skipped = append(skipped, t.Name()+" · "+plan.blocked[t.ID])
		}
	}
	for _, t := range plan.going {
		if picked[t.ID] {
			mine = append(mine, t.Name())
		} else {
			along = append(along, t.Name())
		}
	}
	var left []string
	if len(skipped) > 0 {
		left = []string{i18n.Peek("archive.skipped") + "\n" + named(skipped)}
	}
	if len(plan.roots) == 0 {
		kit.Toast(ui.Current(), "error", strings.Join(append([]string{i18n.Peek("archive.nothing")}, left...), "\n"))
		return
	}
	title := i18n.Peek("archive.askOne")
	if len(plan.going) > 1 {
		title = fill("archive.ask", "count", strconv.Itoa(len(plan.going)))
	}
	body := []string{named(mine)}
	if len(along) > 0 {
		body = append(body, i18n.Peek("archive.along")+"\n"+named(along))
	}
	body = append(append(body, stopNotes(plan.going, checked)...), left...)
	open := app.Selected.Peek()
	var results []gone
	var failed []string
	var last error
	Confirm(app, Spec{
		Title: title, Body: strings.Join(body, "\n\n"), Label: i18n.Peek("archive.confirm"),
		Danger: slices.ContainsFunc(checked, func(r preflightRow) bool {
			return r.Lost && slices.ContainsFunc(plan.going, func(t state.Task) bool { return t.ID == r.TaskID })
		}),
		Run: func(bool) error {
			for _, t := range plan.roots {
				var res reply
				if err := kit.Call(app, time.Minute, "task.archive", map[string]any{"taskId": t.ID, "archived": true}, &res); err != nil {
					failed = append(failed, t.Name()+": "+ErrorText(err))
					if kit.Uncertain(err) {
						last = err
						break
					}
					continue
				}
				results = append(results, gone{id: t.ID, only: res.Changed})
			}
			return nil
		},
		Done: func() {
			count := map[string]bool{}
			for _, g := range results {
				for _, t := range Reach(rows, g.id) {
					count[t.ID] = true
				}
			}
			if len(count) == 1 {
				offerUndo(app, i18n.Peek("archive.doneOne"), results, open)
			} else if len(count) > 1 {
				offerUndo(app, fill("archive.doneMany", "count", strconv.Itoa(len(count))), results, open)
			}
			done()
			if last != nil || len(failed) > 0 {
				kit.Toast(ui.Current(), "error", strings.Join(failed, "\n"))
			}
		},
	})
}

func OfferArchive(app *state.App, taskID string) {
	task, ok := find(app, taskID)
	if !ok || task.Archived {
		return
	}
	kit.ToastAction(ui.Current(), "", fill("archive.landedOffer", "title", task.Name()), i18n.Peek("archive.confirm"), func() { Open(app, taskID) })
}
