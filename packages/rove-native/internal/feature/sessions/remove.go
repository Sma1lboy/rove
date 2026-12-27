package sessions

import (
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type machineRow struct {
	Alias        string `json:"alias"`
	Sandbox      bool   `json:"sandbox"`
	SandboxOwner string `json:"sandboxOwner"`
}

// sandboxes is read only for a session whose code is on another computer.
func sandboxes(app *state.App) (out []machineRow) {
	var reply struct {
		Machines []machineRow `json:"machines"`
	}
	if kit.Call(app, 10*time.Second, "machines.list", nil, &reply) == nil {
		for _, m := range reply.Machines {
			if m.Sandbox {
				out = append(out, m)
			}
		}
	}
	return out
}

func sandboxOwner(app *state.App, machine, taskID string) string {
	if machine == "" {
		return ""
	}
	for _, m := range sandboxes(app) {
		if m.SandboxOwner == taskID {
			return m.Alias
		}
	}
	return ""
}

func inUse(rows []state.Task, machine, except string) bool {
	for _, r := range rows {
		if r.ID != except && r.WorkspaceOn == machine {
			return true
		}
	}
	return false
}

func removalBody(app *state.App, task state.Task, rows []state.Task) string {
	machine := task.WorkspaceOn
	if machine == "" {
		if task.Kind == "dir" {
			return i18n.Peek("sessions.deleteBodyDir")
		}
		return i18n.Peek("sessions.deleteBodyTask")
	}
	key := "sessions.deleteBodyRemote"
	for _, box := range sandboxes(app) {
		if box.Alias != machine {
			continue
		}
		switch {
		case box.SandboxOwner == task.ID:
			key = "sessions.deleteBodySandboxOwner"
		case box.SandboxOwner != "" || inUse(rows, machine, task.ID):
			key = "sessions.deleteBodySandbox"
		default:
			key = "sessions.deleteBodySandboxLast"
		}
	}
	return fill(key, "machine", machine)
}

func runDelete(app *state.App, task state.Task, force, cascade bool) error {
	args := map[string]any{"taskId": task.ID}
	if force {
		args["force"] = true
	}
	if cascade {
		args["cascade"] = true
	}
	var reply struct {
		CheckpointsLeft []struct {
			TaskID string `json:"taskId"`
			To     string `json:"to"`
			Count  *int   `json:"count"`
		} `json:"checkpointsLeft"`
	}
	if err := kit.Call(app, 120*time.Second, "task.delete", args, &reply); err != nil {
		return err
	}
	app.Post(func() {
		name := func(id string) string {
			if t, ok := findTask(app, id); ok {
				return t.Name()
			}
			return id
		}
		for _, left := range reply.CheckpointsLeft {
			key, count := "sessions.checkpointsLeftSome", ""
			if left.Count != nil {
				key, count = "sessions.checkpointsLeft", strconv.Itoa(*left.Count)
			}
			toast(app, "error", fill(key, "title", name(left.TaskID), "to", name(left.To), "count", count))
		}
		app.RefreshTasks()
	})
	return nil
}

// Remove confirms a session's removal. A dirty worktree asks a second time before forcing.
func Remove(app *state.App, id string) {
	task, ok := findTask(app, id)
	if !ok {
		return
	}
	rows := allTasks(app)
	children := childrenOf(rows, id)
	go func() {
		body := removalBody(app, task, rows)
		app.Post(func() {
			req := confirmReq{
				title:  fill("sessions.deleteTitle", "title", task.Name()),
				body:   body,
				ok:     i18n.Peek("sessions.deleteConfirm"),
				danger: true,
				run:    func(cascade bool) error { return runDelete(app, task, false, cascade) },
			}
			if len(children) > 0 {
				req.title = fill("sessions.childrenTitle", "title", task.Name(), "count", strconv.Itoa(len(children)))
				req.body = i18n.Peek("sessions.childrenBody")
				req.ok = i18n.Peek("sessions.childrenPromote")
				req.secondary = i18n.Peek("sessions.childrenCascade")
			}
			req.escalate = func(err error, cascade bool) *confirmReq {
				if kit.ErrorCode(err) != "DIRTY_WORKTREE" {
					return nil
				}
				branch := task.Branch
				if branch == "" {
					branch = task.Title
				}
				reason := strings.Replace(kit.ErrorText(err), "task "+task.ID+" ", "", 1)
				return &confirmReq{
					title:  fill("sessions.forceDeleteTitle", "title", task.Name()),
					body:   fill("sessions.forceBody", "branch", branch) + "\n\n" + fill("sessions.forceReason", "reason", reason),
					ok:     i18n.Peek("sessions.forceDeleteConfirm"),
					danger: true,
					run:    func(bool) error { return runDelete(app, task, true, cascade) },
				}
			}
			ask(app, req)
		})
	}()
}

func forgetProject(app *state.App, repo, label string) {
	ask(app, confirmReq{
		title: fill("sessions.forgetTitle", "title", label),
		body:  i18n.Peek("sessions.forgetBody"),
		ok:    i18n.Peek("sessions.forgetConfirm"),
		run: func(bool) error {
			return kit.Call(app, 30*time.Second, "project.forget", map[string]any{"repo": repo}, nil)
		},
		errText: func(err error) string { return fill("sessions.forgetFailed", "error", kit.ErrorText(err)) },
	})
}

func deleteBot(app *state.App, id, title string) {
	ask(app, confirmReq{
		title:  fill("sessions.deleteBotTitle", "title", title),
		body:   i18n.Peek("sessions.deleteBotBody"),
		ok:     i18n.Peek("sessions.deleteBotConfirm"),
		danger: true,
		run: func(bool) error {
			var reply struct {
				Trash string `json:"trash"`
			}
			if err := kit.Call(app, 60*time.Second, "bots.delete", map[string]any{"taskId": id}, &reply); err != nil {
				return err
			}
			app.Post(func() {
				toast(app, "", fill("sessions.botDeleted", "title", title, "path", reply.Trash))
				app.RefreshTasks()
			})
			return nil
		},
	})
}

func childrenOf(rows []state.Task, id string) (out []state.Task) {
	for _, t := range rows {
		if t.ParentTaskID == id && t.Connector != "bot-chat" {
			out = append(out, t)
		}
	}
	return out
}
