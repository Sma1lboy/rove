package landflow

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const named = 8

type preflightRow struct {
	TaskID            string `json:"taskId"`
	Live              int    `json:"live"`
	Lost              bool   `json:"lost"`
	Blocked           string `json:"blocked"`
	BackgroundUnknown bool   `json:"backgroundUnknown"`
}

type archiveReply struct {
	Changed  []string `json:"changed"`
	Promoted []string `json:"promoted"`
}

// archiver is one "archive this session" from the question to the undo.
type archiver struct {
	m       *dialogModel
	app     *state.App
	id      string
	title   string
	rows    []bridge.TaskRow
	reply   archiveReply
	going   []bridge.TaskRow
	checked map[string]preflightRow
}

// archive asks before archiving whatever archiving would cost: a sandbox,
// child sessions, running work or a conversation that cannot be picked up.
func (m *dialogModel) archive(app *state.App, taskID string) {
	a := &archiver{m: m, app: app, id: taskID, title: taskID, rows: slices.Clone(app.Tasks.Peek()), checked: map[string]preflightRow{}}
	for _, row := range a.rows {
		if row.ID == taskID {
			a.title = row.Name()
		}
	}
	reach := map[string]bool{taskID: true}
	for grew := true; grew; {
		grew = false
		for _, row := range a.rows {
			if row.ParentTaskID != "" && reach[row.ParentTaskID] && !reach[row.ID] && !row.Archived {
				reach[row.ID], grew = true, true
			}
		}
	}
	ids := make([]string, 0, len(reach))
	for _, row := range a.rows {
		if reach[row.ID] {
			a.going = append(a.going, row)
			ids = append(ids, row.ID)
		}
	}
	go func() {
		var machines struct {
			Machines []struct {
				Alias        string `json:"alias"`
				Sandbox      bool   `json:"sandbox"`
				SandboxOwner string `json:"sandboxOwner"`
			} `json:"machines"`
		}
		_ = kit.Call(app, 15*time.Second, "machines.list", map[string]any{}, &machines)
		box := ""
		for _, machine := range machines.Machines {
			if machine.Sandbox && machine.SandboxOwner == taskID {
				box = machine.Alias
			}
		}
		var check struct {
			Tasks []preflightRow `json:"tasks"`
		}
		err := error(nil)
		if box == "" {
			err = kit.Call(app, 15*time.Second, "task.archivePreflight", map[string]any{"taskIds": ids}, &check)
		}
		app.Post(func() {
			for _, row := range check.Tasks {
				a.checked[row.TaskID] = row
			}
			if err != nil {
				for _, id := range ids {
					a.checked[id] = preflightRow{TaskID: id, Blocked: "unknown"}
				}
			}
			a.ask(box)
		})
	}()
}

func (a *archiver) ask(box string) {
	if box != "" {
		a.m.show(ConfirmSpec{
			Key: "archive", Title: Fill("landflow.sandboxTitle", "title", a.title), Body: Fill("landflow.sandboxBody", "machine", box),
			Label: i18n.Peek("landflow.sandboxConfirm"), Danger: true,
			OnConfirm: a.send(nil), OnSuccess: a.done, Escalate: a.busy(nil),
		})
		return
	}
	children := 0
	for _, row := range a.going {
		if row.ParentTaskID == a.id && row.Connector != "bot-chat" {
			children++
		}
	}
	if children > 0 {
		a.askChildren(children)
		return
	}
	row := a.checked[a.id]
	unknown := row.Blocked == "unknown"
	notes := a.notes(a.going)
	line := a.title
	if unknown {
		line += " · " + why("unknown")
	}
	switch {
	case row.Blocked != "" && !unknown:
		a.askBusy(append([]string{a.title + " · " + why(row.Blocked)}, notes...))
	case !row.Lost && !unknown:
		a.attempt()
	default:
		a.m.show(ConfirmSpec{
			Key: "archive", Title: i18n.Peek("landflow.askOne"), Body: strings.Join(append([]string{line}, notes...), "\n\n"),
			Label: i18n.Peek("landflow.archive"), Danger: true,
			OnConfirm: a.send(nil), OnSuccess: a.done, Escalate: a.busy(nil),
		})
	}
}

func (a *archiver) askChildren(children int) {
	var own, blocked []bridge.TaskRow
	for _, row := range a.going {
		if row.ID == a.id || row.ParentTaskID == a.id && row.Connector == "bot-chat" {
			own = append(own, row)
		}
		if b := a.checked[row.ID].Blocked; b != "" {
			blocked = append(blocked, row)
		}
	}
	all := Fill("landflow.archiveAll", "count", strconv.Itoa(len(a.going)))
	body := append([]string{i18n.Peek("landflow.childrenBody")}, a.notes(own)...)
	if notes := a.notes(a.going); len(notes) > 0 {
		body = append(body, all+"\n"+strings.Join(notes, "\n"))
	}
	if len(blocked) > 0 {
		body = append(body, i18n.Peek("landflow.stillBusy")+"\n"+listed(blocked, func(row bridge.TaskRow) string {
			return row.Name() + " · " + why(a.checked[row.ID].Blocked)
		}))
	}
	promote := map[string]any{"promote": true}
	a.m.show(ConfirmSpec{
		Key: "archive", Title: Fill("landflow.childrenTitle", "title", a.title, "count", strconv.Itoa(children)),
		Body: strings.Join(body, "\n\n"), Label: i18n.Peek("landflow.childrenPromote"),
		OnConfirm: a.send(promote), OnSuccess: a.done, Escalate: a.busy(promote),
		Second: all, OnSecond: a.send(nil), SecondEscalate: a.busy(nil),
	})
}

func (a *archiver) notes(rows []bridge.TaskRow) []string {
	var live, lost, unsure []bridge.TaskRow
	for _, row := range rows {
		c := a.checked[row.ID]
		if c.Live > 0 {
			live = append(live, row)
		}
		if c.Lost {
			lost = append(lost, row)
		}
		if c.BackgroundUnknown {
			unsure = append(unsure, row)
		}
	}
	var out []string
	if len(live) == 1 {
		out = append(out, i18n.Peek("landflow.stopsOne"))
	} else if len(live) > 1 {
		out = append(out, Fill("landflow.stops", "count", strconv.Itoa(len(live))))
	}
	if len(lost) > 0 {
		out = append(out, i18n.Peek("landflow.lost")+"\n"+listed(lost, bridge.TaskRow.Name))
	}
	if len(unsure) > 0 {
		out = append(out, i18n.Peek("landflow.backgroundUnknown")+"\n"+listed(unsure, bridge.TaskRow.Name))
	}
	return out
}

func listed(rows []bridge.TaskRow, text func(bridge.TaskRow) string) string {
	var lines []string
	for _, row := range rows[:min(len(rows), named)] {
		lines = append(lines, text(row))
	}
	if more := len(rows) - named; more > 0 {
		lines = append(lines, "+"+strconv.Itoa(more))
	}
	return strings.Join(lines, "\n")
}

func why(blocked string) string { return i18n.Peek("landflow.why." + blocked) }

func (a *archiver) send(extra map[string]any) func() error {
	args := map[string]any{"taskId": a.id, "archived": true}
	for k, v := range extra {
		args[k] = v
	}
	return func() error { return kit.Call(a.app, 30*time.Second, "task.archive", args, &a.reply) }
}

func (a *archiver) busy(extra map[string]any) *Escalation {
	forced := map[string]any{"force": true}
	for k, v := range extra {
		forced[k] = v
	}
	return &Escalation{
		Match: taskBusy,
		Title: func(error) string { return i18n.Peek("landflow.busyTitle") },
		Body:  func(error) string { return Fill("landflow.busyBody", "title", a.title) },
		Label: i18n.Peek("landflow.busyConfirm"),
		Run:   func(error) error { return a.send(forced)() },
	}
}

func taskBusy(err error) bool {
	var api *bridge.APIError
	return errors.As(err, &api) && strings.Contains(api.Code, "TASK_BUSY")
}

func (a *archiver) askBusy(notes []string) {
	a.m.show(ConfirmSpec{
		Key: "archive", Title: i18n.Peek("landflow.busyTitle"),
		Body:  strings.Join(append([]string{Fill("landflow.busyBody", "title", a.title)}, notes...), "\n\n"),
		Label: i18n.Peek("landflow.busyConfirm"), Danger: true,
		OnConfirm: a.send(map[string]any{"force": true}), OnSuccess: a.done,
	})
}

// attempt archives a session that costs nothing to archive, without asking.
func (a *archiver) attempt() {
	send := a.send(nil)
	go func() {
		err := send()
		a.app.Post(func() {
			switch {
			case err == nil:
				a.done()
			case taskBusy(err):
				a.askBusy(nil)
			default:
				a.m.toast(Fill("landflow.archiveFailed", "error", kit.ErrorText(err)), true, "", nil)
			}
		})
	}()
}

func (a *archiver) done() {
	undo := map[string]any{"taskId": a.id, "archived": false}
	if len(a.reply.Changed) > 0 {
		undo["only"] = a.reply.Changed
	}
	if len(a.reply.Promoted) > 0 {
		undo["adopt"] = a.reply.Promoted
	}
	a.m.toast(Fill("landflow.archived", "title", a.title), false, i18n.Peek("landflow.undo"), func() {
		go func() {
			err := kit.Call(a.app, 30*time.Second, "task.archive", undo, nil)
			a.app.Post(func() {
				if err != nil {
					a.m.toast(Fill("landflow.restoreFailed", "error", kit.ErrorText(err)), true, "", nil)
				}
			})
		}()
	})
}
