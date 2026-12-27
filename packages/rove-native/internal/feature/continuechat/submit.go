package continuechat

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// errUnsure: the start was accepted and nothing says how it ended.
var errUnsure = errors.New("outcome unknown")

// started resolves a queued start to its session.
func (d *dialogState) started(ids []string, pending string) (string, error) {
	if id := firstTaskID(ids); id != "" || pending == "" {
		return id, nil
	}
	return d.waitPending(pending)
}

// finish runs on the UI thread. An unknown outcome locks the button: nothing is sent again by itself.
func (d *dialogState) finish(app *state.App, id string, err error) bool {
	d.busy.Set(false)
	if err != nil {
		msg := kit.ErrorText(err)
		var api *bridge.APIError
		switch {
		case errors.As(err, &api) && slices.Contains(engineStartCodes, api.Code):
			// The session may exist without its engine: sending again would open a second one.
			d.uncertain.Set(true)
			msg += "\n" + i18n.Peek("newsession.uncertain")
		case errors.Is(err, errUnsure) || bridge.Uncertain(err):
			d.uncertain.Set(true)
			msg = i18n.Peek("newsession.uncertain")
		}
		d.err.Set(msg)
		if !d.open.Peek() {
			kit.Toast(d.ctx, "error", msg)
		}
		return false
	}
	if d.mode.Peek() == modeFork {
		delete(d.drafts, d.taskID.Peek())
	}
	d.mode.Set(0) // nothing left to keep
	d.open.Set(false)
	app.RefreshTasks()
	if id != "" {
		app.Select(id)
	}
	return true
}

func (d *dialogState) waitPending(id string) (string, error) {
	for i := 0; i < 600; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		var list struct {
			Starts []struct {
				ID       string `json:"id"`
				Error    string `json:"error"`
				Progress string `json:"progress"`
			} `json:"starts"`
			Started map[string]string `json:"started"`
		}
		err := d.request(ctx, "pendingStart.list", nil, &list)
		cancel()
		if err == nil {
			if taskID := list.Started[id]; taskID != "" {
				return taskID, nil
			}
			for _, st := range list.Starts {
				if st.ID == id && st.Error != "" {
					return "", errors.New(st.Error)
				}
			}
			time.Sleep(time.Second)
			continue
		}
		if i >= 4 {
			return "", errUnsure
		}
		time.Sleep(time.Second)
	}
	return "", errUnsure
}

func (d *dialogState) close() {
	if d.busy.Peek() {
		return
	}
	d.keepDraft()
	d.open.Set(false)
}

func (d *dialogState) submitFork(app *state.App, task bridge.TaskRow) {
	if d.busy.Peek() || d.uncertain.Peek() {
		return
	}
	prompt := strings.TrimSpace(d.prompt.Peek())
	if prompt == "" {
		d.err.Set(i18n.T("continuechat.forkNeeds"))
		return
	}
	base := strings.TrimSpace(d.base.Peek())
	if base == "" {
		base = defaultBase(task)
	}
	args := map[string]any{
		"repo":       task.Repo,
		"source":     task.ID,
		"baseBranch": base,
		"prompt":     prompt,
	}
	if engine := d.engine.Peek(); engine != "" {
		args["engine"] = engine
	} else if task.Engine != nil && task.Engine.ID != "" {
		args["engine"] = task.Engine.ID
	}
	if n := d.attempts.Peek(); n > 1 && task.WorkspaceOn == "" {
		args["count"] = n
	}
	if task.Branch != "" && base == task.Branch {
		args["forkFrom"] = task.ID
	}
	d.busy.Set(true)
	d.err.Set("")
	go func() {
		var reply forkReply
		// No deadline: a write that times out here may still land.
		err := d.request(context.Background(), "tab.forkTask", args, &reply)
		var id string
		if err == nil {
			id, err = d.started(reply.TaskIDs, reply.PendingStartID)
		}
		d.post(func() {
			if !d.finish(app, id, err) {
				return
			}
			if reply.ForkRefused != "" {
				kit.Toast(d.ctx, "warning", fmt.Sprintf(i18n.Peek("continuechat.forkLeftBehind"), reply.ForkRefused))
			}
		})
	}()
}

var engineStartCodes = []string{
	"SESSION_FAILED", "NOT_DELIVERED", "ENGINE_NOT_RUNNING", "ENGINE_LIMIT",
	"ENGINE_ADMISSION_BUSY", "ENGINE_ADMISSION_UNAVAILABLE",
}

func firstTaskID(ids []string) string {
	for _, id := range ids {
		if strings.TrimSpace(id) != "" {
			return id
		}
	}
	return ""
}

func (d *dialogState) submitRunAgain(app *state.App, task bridge.TaskRow) {
	if d.busy.Peek() || d.loading.Peek() || d.uncertain.Peek() {
		return
	}
	brief := d.brief.Peek()
	if brief == nil || strings.TrimSpace(brief.Prompt) == "" {
		d.err.Set(i18n.T("continuechat.runAgainNoPrompt"))
		return
	}
	args := map[string]any{
		"repo":   brief.Repo,
		"prompt": brief.Prompt,
	}
	if args["repo"] == "" {
		args["repo"] = task.Repo
	}
	engine := d.engine.Peek()
	if engine == "" {
		engine = brief.Engine
	}
	if engine == "" && task.Engine != nil {
		engine = task.Engine.ID
	}
	if engine != "" {
		args["engine"] = engine
		same := brief.Engine == "" || engine == brief.Engine
		if same && brief.Model != "" {
			args["model"] = brief.Model
		}
		if same && brief.Effort != "" {
			args["effort"] = brief.Effort
		}
	}
	if brief.BaseRef != "" {
		args["baseBranch"] = brief.BaseRef
	}
	if brief.CodeOn != nil {
		args["machine"] = brief.CodeOn.Machine
		if brief.CodeOn.InPlace {
			args["noWorktree"] = true
		}
	} else if task.Machine != nil {
		args["machine"] = task.Machine.ID
		args["engineThere"] = true
		args["sentBefore"] = true
	} else if brief.Machine != nil && brief.Machine.ID != "" {
		args["machine"] = brief.Machine.ID
		args["engineThere"] = true
		args["sentBefore"] = true
	}
	d.busy.Set(true)
	d.err.Set("")
	go func() {
		var reply spawnReply
		err := d.request(context.Background(), "task.spawn", args, &reply)
		var id string
		if err == nil {
			id, err = d.started(reply.TaskIDs, reply.PendingStartID)
		}
		d.post(func() { d.finish(app, id, err) })
	}()
}
