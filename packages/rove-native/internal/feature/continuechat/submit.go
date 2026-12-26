package continuechat

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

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
			return "", err
		}
		time.Sleep(time.Second)
	}
	return "", context.DeadlineExceeded
}

func (d *dialogState) submitFork(app *state.App, task bridge.TaskRow) {
	if d.busy.Peek() || d.uncertain.Peek() {
		return
	}
	prompt := strings.TrimSpace(d.prompt.Peek())
	if prompt == "" {
		d.err.Set(i18n.Peek("continuechat.forkNeeds"))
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
	}
	if n := d.attempts.Peek(); n > 1 && task.WorkspaceOn == "" {
		args["count"] = n
	}
	if task.Branch != "" && base == task.Branch {
		args["forkFrom"] = task.ID
	}
	d.busy.Set(true)
	d.err.Set("")
	key := d.draftKey()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		var reply forkReply
		err := d.request(ctx, "tab.forkTask", args, &reply)
		if err == nil && len(reply.TaskIDs) == 0 && reply.PendingStartID != "" {
			if id, waitErr := d.waitPending(reply.PendingStartID); waitErr != nil {
				err = waitErr
			} else if id != "" {
				reply.TaskIDs = []string{id}
			}
		}
		d.post(func() {
			if d.failed(err) {
				return
			}
			d.finish(key)
			if reply.ForkRefused != "" && d.ctx != nil {
				d.ctx.AddToast(ui.Toast{
					ID: "continuechat-fork-left", Type: "warning",
					Title: fmt.Sprintf(i18n.Peek("continuechat.forkLeftBehind"), reply.ForkRefused),
				})
			}
			app.RefreshTasks()
			if id := firstTaskID(reply.TaskIDs); id != "" {
				app.Select(id)
			}
		})
	}()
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
		d.err.Set(i18n.Peek("continuechat.runAgainNoPrompt"))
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
	if engine != "" {
		args["engine"] = engine
		if engine == brief.Engine {
			if brief.Model != "" {
				args["model"] = brief.Model
			}
			if brief.Effort != "" {
				args["effort"] = brief.Effort
			}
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
	key := d.draftKey()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		var reply spawnReply
		err := d.request(ctx, "task.spawn", args, &reply)
		if err == nil && len(reply.TaskIDs) == 0 && reply.PendingStartID != "" {
			if id, waitErr := d.waitPending(reply.PendingStartID); waitErr != nil {
				err = waitErr
			} else if id != "" {
				reply.TaskIDs = []string{id}
			}
		}
		d.post(func() {
			if d.failed(err) {
				return
			}
			d.finish(key)
			app.RefreshTasks()
			if id := firstTaskID(reply.TaskIDs); id != "" {
				app.Select(id)
			}
		})
	}()
}

func (d *dialogState) failed(err error) bool {
	d.busy.Set(false)
	if err == nil {
		return false
	}
	var api *bridge.APIError
	engineStart := errors.As(err, &api) && slices.Contains(engineStartCodes, api.Code)
	switch {
	case engineStart:
		d.uncertain.Set(true)
		d.err.Set(bridge.ErrorText(err) + "\n" + i18n.Peek("continuechat.uncertain"))
	case bridge.Uncertain(err) || errors.Is(err, context.DeadlineExceeded):
		d.uncertain.Set(true)
		d.err.Set(i18n.Peek("continuechat.uncertain"))
	default:
		d.err.Set(bridge.ErrorText(err))
	}
	return true
}

var engineStartCodes = []string{
	"SESSION_FAILED", "NOT_DELIVERED", "ENGINE_NOT_RUNNING", "ENGINE_LIMIT",
	"ENGINE_ADMISSION_BUSY", "ENGINE_ADMISSION_UNAVAILABLE",
}

func (d *dialogState) finish(key string) {
	delete(d.drafts, key)
	d.open.Set(false)
	d.taskID.Set("")
}
