package continuechat

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"rove-native/internal/archiveflow"
	"rove-native/internal/bridge"
)

// resumeAt is a session an earlier write already made.
type resumeAt struct {
	task, tab string
	dead      bool // its engine exited and needs reviving
}

type errorDetail struct {
	TaskID  string          `json:"taskId"`
	TabID   string          `json:"tabId"`
	Session string          `json:"session"`
	GroupID string          `json:"groupId"`
	Failure json.RawMessage `json:"failure"`
}

func detailOf(err error) errorDetail {
	var api *bridge.APIError
	if !errors.As(err, &api) {
		return errorDetail{}
	}
	var body struct {
		errorDetail
		Detail *errorDetail `json:"detail"`
	}
	_ = json.Unmarshal(api.Detail, &body)
	if body.Detail != nil {
		return *body.Detail
	}
	return body.errorDetail
}

func writeTimeout(op string) time.Duration {
	switch op {
	case "tab.new":
		return 3 * time.Minute
	case "tab.send", "term.revive", "task.openScratch":
		return time.Minute
	}
	return 5 * time.Minute
}

func (p *page) request(op string, args map[string]any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout(op))
	defer cancel()
	err := p.app.Client.Request(ctx, op, args, out)
	// A write that timed out may still land.
	if errors.Is(err, context.DeadlineExceeded) {
		return errUnsure
	}
	return err
}

// write is rove-web's resumable: sent again, the same start goes into the
// session it already made and does not make another. Off the UI thread, one at
// a time per form.
func (p *page) write(f *form, op string, args map[string]any, out *started) error {
	target := map[string]any{}
	for k, v := range args {
		if k != "title" && k != "prompt" {
			target[k] = v
		}
	}
	raw, _ := json.Marshal(target)
	key := op + string(raw)
	prompt, _ := args["prompt"].(string)
	f.canResume = false
	if at, ok := f.resume[key]; ok {
		f.canResume = true
		if op != "task.spawn" && op != "tab.new" {
			out.TaskID = at.task
			return nil
		}
		to := map[string]any{"taskId": at.task}
		if at.tab != "" {
			to["tabId"] = at.tab
			if at.dead {
				if err := p.request("term.revive", map[string]any{"taskId": at.task, "tabId": at.tab, "restartExited": true}, nil); err != nil {
					return err
				}
			}
		}
		to["prompt"] = prompt
		var sent started
		if err := p.request("tab.send", to, &sent); err != nil {
			return err
		}
		if sent.Delivered == nil || !*sent.Delivered {
			return errUnsure
		}
		out.TaskIDs, out.TabID = []string{at.task}, at.tab
		return nil
	}
	err := p.request(op, args, out)
	switch {
	case err == nil && (op == "task.openScratch" || op == "task.openCheckout") && out.TaskID != "":
		f.resume[key] = resumeAt{task: out.TaskID}
	case engineStartFailed(err) && prompt != "" && (op == "task.spawn" || op == "tab.new"):
		d := detailOf(err)
		if d.TaskID == "" || op == "tab.new" && d.TaskID != args["taskId"] {
			break
		}
		at := resumeAt{task: d.TaskID, tab: d.TabID, dead: len(d.Failure) > 0}
		if at.tab == "" {
			_, at.tab, _ = strings.Cut(d.Session, "::")
		}
		if at.tab == "" && at.dead {
			at.tab = "tab-1"
		}
		// A new tab with no known id would send into whichever tab is active.
		if at.tab != "" || op == "task.spawn" {
			f.resume[key] = at
			f.canResume = true
		}
	}
	return err
}

// offerArchive asks about the session a retry replaces.
func (p *page) offerArchive(taskID string) {
	task, ok := p.task(taskID)
	if !ok {
		return
	}
	archiveflow.Confirm(p.app, archiveflow.Spec{
		Title: strings.Replace(peek("continuechat.archiveTitle"), "%s", task.Name(), 1),
		Body:  peek("continuechat.archiveBody"),
		Label: peek("continuechat.archiveConfirm"),
		Run:   func(bool) error { return nil },
		Done:  func() { archiveflow.Open(p.app, taskID) },
	})
}
