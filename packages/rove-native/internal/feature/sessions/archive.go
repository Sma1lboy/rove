package sessions

import (
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type preflightRow struct {
	TaskID            string `json:"taskId"`
	Live              int    `json:"live"`
	Blocked           string `json:"blocked"`
	Lost              bool   `json:"lost"`
	BackgroundUnknown bool   `json:"backgroundUnknown"`
}

type archiveReply struct {
	Changed  []string `json:"changed"`
	Promoted []string `json:"promoted"`
}

func allTasks(app *state.App) []state.Task {
	p := app.Payload.Peek()
	out := make([]state.Task, 0, len(p.Tasks)+len(p.Archived))
	return append(append(out, p.Tasks...), p.Archived...)
}

func findTask(app *state.App, id string) (state.Task, bool) {
	for _, t := range allTasks(app) {
		if t.ID == id {
			return t, true
		}
	}
	return state.Task{}, false
}

func subtreeOf(rows []state.Task, id string) map[string]bool {
	reach := map[string]bool{id: true}
	for grew := true; grew; {
		grew = false
		for _, t := range rows {
			if !reach[t.ID] && reach[t.ParentTaskID] {
				reach[t.ID], grew = true, true
			}
		}
	}
	return reach
}

func childrenOf(rows []state.Task, id string) (out []state.Task) {
	for _, t := range rows {
		if t.ParentTaskID == id && t.Connector != "bot-chat" {
			out = append(out, t)
		}
	}
	return out
}

const namedRows = 8

func named(labels []string) string {
	if more := len(labels) - namedRows; more > 0 {
		return strings.Join(labels[:namedRows], "\n") + "\n+" + strconv.Itoa(more)
	}
	return strings.Join(labels, "\n")
}

func blockedText(why string) string {
	switch why {
	case "working":
		return i18n.Peek("sessions.archiveWorking")
	case "waiting":
		return i18n.Peek("sessions.archiveWaiting")
	case "queued":
		return i18n.Peek("sessions.archiveQueued")
	case "background":
		return i18n.Peek("sessions.archiveBackground")
	}
	return i18n.Peek("sessions.archiveUnread")
}

func stopNotes(going []state.Task, checked map[string]preflightRow) (notes []string) {
	live := 0
	var lost, unsure []string
	for _, t := range going {
		row := checked[t.ID]
		if row.Live > 0 {
			live++
		}
		if row.Lost {
			lost = append(lost, t.Name())
		}
		if row.BackgroundUnknown {
			unsure = append(unsure, t.Name())
		}
	}
	if live == 1 {
		notes = append(notes, fill("sessions.archiveStopsOne"))
	} else if live > 1 {
		notes = append(notes, fill("sessions.archiveStops", "count", strconv.Itoa(live)))
	}
	if len(lost) > 0 {
		notes = append(notes, i18n.Peek("sessions.archiveLost")+"\n"+named(lost))
	}
	if len(unsure) > 0 {
		notes = append(notes, i18n.Peek("sessions.archiveBackgroundUnknown")+"\n"+named(unsure))
	}
	return notes
}

// preflight reads what archiving would stop. A read that fails marks every session unknown, so it asks.
func preflight(app *state.App, ids []string) map[string]preflightRow {
	var reply struct {
		Tasks []preflightRow `json:"tasks"`
	}
	err := call(app, 15*time.Second, "task.archivePreflight", map[string]any{"taskIds": ids}, &reply)
	out := make(map[string]preflightRow, len(ids))
	if err != nil {
		for _, id := range ids {
			out[id] = preflightRow{TaskID: id, Blocked: "unknown"}
		}
	}
	for _, row := range reply.Tasks {
		out[row.TaskID] = row
	}
	return out
}

func restore(app *state.App, id string) {
	go func() {
		err := call(app, 30*time.Second, "task.archive", map[string]any{"taskId": id, "archived": false}, nil)
		app.Post(func() {
			if err != nil {
				toast(app, "error", fill("sessions.restoreFailed", "error", errorText(err)))
				return
			}
			app.RefreshTasks()
		})
	}()
}

func undoArchive(app *state.App, id string, reply archiveReply) {
	go func() {
		args := map[string]any{"taskId": id, "archived": false}
		if len(reply.Changed) > 0 {
			args["only"] = reply.Changed
		}
		if len(reply.Promoted) > 0 {
			args["adopt"] = reply.Promoted
		}
		if err := call(app, 30*time.Second, "task.archive", args, nil); err != nil {
			app.Post(func() { toast(app, "error", fill("sessions.restoreFailed", "error", errorText(err))) })
		}
	}()
}

func runArchive(app *state.App, task state.Task, extra map[string]any) error {
	args := map[string]any{"taskId": task.ID, "archived": true}
	for k, v := range extra {
		args[k] = v
	}
	var reply archiveReply
	if err := call(app, 30*time.Second, "task.archive", args, &reply); err != nil {
		return err
	}
	app.Post(func() {
		done := "sessions.archivedDone"
		if task.Connector == "bot" {
			done = "sessions.botHidden"
		}
		text := fill(done, "title", task.Name())
		if extra["promote"] == true && len(reply.Promoted) == 0 {
			toast(app, "", text)
			return
		}
		toastWith(app, ui.Toast{
			ID: "sessions-archived-" + task.ID, Title: text, Action: i18n.Peek("sessions.undo"), Timeout: 8 * time.Second,
			OnAction: func() { undoArchive(app, task.ID, reply) },
		})
	})
	return nil
}

func busyConfirm(app *state.App, task state.Task, notes []string, extra map[string]any) *confirmReq {
	return &confirmReq{
		title: i18n.Peek("sessions.busyTitle"),
		body:  strings.Join(append([]string{fill("sessions.busyBody", "title", task.Name())}, notes...), "\n\n"),
		ok:    i18n.Peek("sessions.busyConfirm"),
		run: func(bool) error {
			forced := map[string]any{"force": true}
			for k, v := range extra {
				forced[k] = v
			}
			return runArchive(app, task, forced)
		},
	}
}

func archiveNow(app *state.App, task state.Task) {
	go func() {
		err := runArchive(app, task, nil)
		if err == nil {
			return
		}
		app.Post(func() {
			if errorCode(err) == "TASK_BUSY" {
				ask(app, *busyConfirm(app, task, nil, nil))
				return
			}
			toast(app, "error", fill("sessions.archiveFailed", "error", errorText(err)))
		})
	}()
}

// Archive follows rove-web's archiveFlow: read first, ask when anything would be lost or stopped.
func Archive(app *state.App, id string) {
	task, ok := findTask(app, id)
	if !ok {
		return
	}
	if task.Archived {
		restore(app, id)
		return
	}
	rows := allTasks(app)
	reach := subtreeOf(rows, id)
	var going []state.Task
	ids := []string{}
	for _, t := range rows {
		if reach[t.ID] {
			going = append(going, t)
			ids = append(ids, t.ID)
		}
	}
	children := childrenOf(rows, id)
	machine := task.WorkspaceOn
	go func() {
		sandbox := sandboxOwner(app, machine, id)
		checked := preflight(app, ids)
		app.Post(func() {
			escalate := func(extra func(secondary bool) map[string]any) func(error, bool) *confirmReq {
				return func(err error, secondary bool) *confirmReq {
					if errorCode(err) != "TASK_BUSY" {
						return nil
					}
					return busyConfirm(app, task, nil, extra(secondary))
				}
			}
			none := func(bool) map[string]any { return nil }
			if sandbox != "" {
				ask(app, confirmReq{
					title:    fill("sessions.archiveSandboxTitle", "title", task.Name()),
					body:     fill("sessions.archiveSandboxBody", "machine", sandbox),
					ok:       i18n.Peek("sessions.archiveSandboxConfirm"),
					danger:   true,
					run:      func(bool) error { return runArchive(app, task, nil) },
					escalate: escalate(none),
				})
				return
			}
			notes := stopNotes(going, checked)
			if len(children) == 0 {
				row := checked[id]
				unknown := row.Blocked == "unknown"
				if row.Blocked != "" && !unknown {
					why := task.Name() + " · " + blockedText(row.Blocked)
					ask(app, *busyConfirm(app, task, append([]string{why}, notes...), nil))
					return
				}
				if !row.Lost && !unknown {
					archiveNow(app, task)
					return
				}
				head := task.Name()
				if unknown {
					head += " · " + blockedText("unknown")
				}
				ask(app, confirmReq{
					title:    i18n.Peek("sessions.archiveAskOne"),
					body:     strings.Join(append([]string{head}, notes...), "\n\n"),
					ok:       i18n.Peek("sessions.menuArchive"),
					danger:   true,
					run:      func(bool) error { return runArchive(app, task, nil) },
					escalate: escalate(none),
				})
				return
			}
			var own, busy []state.Task
			var busyRows []string
			for _, t := range going {
				if t.ID == id || (t.ParentTaskID == id && t.Connector == "bot-chat") {
					own = append(own, t)
				}
				if why := checked[t.ID].Blocked; why != "" {
					busy = append(busy, t)
					busyRows = append(busyRows, t.Name()+" · "+blockedText(why))
				}
			}
			all := fill("sessions.archiveAll", "count", strconv.Itoa(len(going)))
			body := append([]string{i18n.Peek("sessions.archiveChildrenBody")}, stopNotes(own, checked)...)
			if len(notes) > 0 {
				body = append(body, all+"\n"+strings.Join(notes, "\n"))
			}
			if len(busy) > 0 {
				body = append(body, i18n.Peek("sessions.archiveStillBusy")+"\n"+named(busyRows))
			}
			promote := map[string]any{"promote": true}
			ask(app, confirmReq{
				title:     fill("sessions.childrenTitle", "title", task.Name(), "count", strconv.Itoa(len(children))),
				body:      strings.Join(body, "\n\n"),
				ok:        i18n.Peek("sessions.childrenPromote"),
				secondary: all,
				run: func(secondary bool) error {
					if secondary {
						return runArchive(app, task, nil)
					}
					return runArchive(app, task, promote)
				},
				escalate: escalate(func(secondary bool) map[string]any {
					if secondary {
						return nil
					}
					return promote
				}),
			})
		})
	}()
}
