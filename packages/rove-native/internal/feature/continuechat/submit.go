package continuechat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/attach"
	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type codeOn struct {
	Machine string `json:"machine"`
	InPlace bool   `json:"inPlace"`
}

type rerunBrief struct {
	Prompt  string  `json:"prompt"`
	Repo    string  `json:"repo"`
	Engine  string  `json:"engine"`
	Model   string  `json:"model"`
	Effort  string  `json:"effort"`
	BaseRef string  `json:"baseRef"`
	CodeOn  *codeOn `json:"codeOn"`
}

// started is what tab.forkTask and task.spawn answer with.
type started struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	ForkRefused    string   `json:"forkRefused"`
	PendingStartID string   `json:"pendingStartId"`
}

// errUnsure: the start was accepted and nothing says how it ended.
var errUnsure = errors.New("outcome unknown")

var peek = i18n.Peek

var errorText = kit.ErrorText

func wantOf(b *rerunBrief) feature.EngineSet {
	return feature.EngineSet{Engine: b.Engine, Model: b.Model, Effort: b.Effort}
}

func machineOf(t bridge.TaskRow) string {
	if t.Machine == nil {
		return ""
	}
	return t.Machine.ID
}

// branchOf is where a fork starts unless the user names another branch.
func branchOf(t bridge.TaskRow) string {
	if t.Branch != "" {
		return t.Branch
	}
	return "main"
}

// withRefs appends the attached files the way rove-web does.
func withRefs(prompt string, files []feature.Attachment) string {
	if len(files) == 0 {
		return prompt
	}
	lines := make([]string, len(files))
	for i, a := range files {
		lines[i] = attach.Label(a.Path, i) + ": " + a.Path
	}
	refs := strings.Join(lines, "\n")
	if strings.TrimSpace(prompt) == "" {
		return refs
	}
	return prompt + "\n\n" + refs
}

func (p *page) offline() bool { return p.app.Conn.Get().Status != state.Open }

// blocked is why the primary button is off. Reads are tracked.
func (p *page) blocked(f *form) bool {
	if f.busy.Get() || f.uncertain.Get() || f.loading.Get() || p.offline() || p.hooks.Pending(p.app, p.handle(f)) > 0 {
		return true
	}
	empty := strings.TrimSpace(f.prompt.Get()) == "" && len(f.files.Get()) == 0
	switch f.kind() {
	case state.ContinueRunAgain:
		b := f.brief.Get()
		return b == nil || strings.TrimSpace(b.Prompt) == ""
	case state.ContinueHandoff:
		return empty || f.picker.Set().Engine == "" || !f.picker.Ready()
	}
	return empty
}

// submit is the only place the page writes. It does nothing while an earlier
// write has no known outcome.
func (p *page) submit(f *form) {
	if f.busy.Peek() || f.uncertain.Peek() || f.loading.Peek() || p.offline() || p.hooks.Pending(p.app, p.handle(f)) > 0 {
		return
	}
	task, ok := p.task(f.c.TaskID)
	if !ok {
		f.err.Set(peek("continuechat.gone"))
		return
	}
	// With no engine list yet, say what the source used rather than let the
	// default engine take its place.
	set := f.picker.Set()
	switch f.kind() {
	case state.ContinueFork:
		if set.Engine == "" && task.Engine != nil {
			set.Engine = task.Engine.ID
		}
		p.fork(f, task, set)
	case state.ContinueRunAgain:
		if b := f.brief.Peek(); set.Engine == "" && b != nil {
			set = wantOf(b)
		}
		p.runAgain(f, task, set)
	case state.ContinueHandoff:
		if set.Engine == "" || !f.picker.Ready() {
			f.picker.Open()
			return
		}
		p.handoff(f, set)
	}
}

func pins(args map[string]any, set feature.EngineSet) {
	if set.Engine == "" {
		return
	}
	args["engine"] = set.Engine
	if set.Model != "" {
		args["model"] = set.Model
	}
	if set.Effort != "" {
		args["effort"] = set.Effort
	}
}

func (p *page) fork(f *form, task bridge.TaskRow, set feature.EngineSet) {
	prompt := withRefs(strings.TrimSpace(f.prompt.Peek()), f.files.Peek())
	if prompt == "" {
		f.err.Set(peek("continuechat.forkNeeds"))
		return
	}
	base := strings.TrimSpace(f.base.Peek())
	if base == "" {
		base = branchOf(task)
	}
	args := map[string]any{"repo": task.Repo, "source": task.ID, "baseBranch": base, "prompt": prompt}
	pins(args, set)
	if n := f.attempts.Peek(); n > 1 && task.WorkspaceOn == "" {
		args["count"] = n
	}
	if base == task.Branch {
		args["forkFrom"] = task.ID
	}
	p.create(f, "tab.forkTask", args)
}

func (p *page) runAgain(f *form, task bridge.TaskRow, set feature.EngineSet) {
	b := f.brief.Peek()
	if b == nil || strings.TrimSpace(b.Prompt) == "" {
		f.err.Set(peek("continuechat.runAgainNoPrompt"))
		return
	}
	args := map[string]any{"repo": b.Repo, "prompt": b.Prompt}
	pins(args, set)
	if b.BaseRef != "" {
		args["baseBranch"] = b.BaseRef
	}
	switch {
	case b.CodeOn != nil:
		args["machine"] = b.CodeOn.Machine
		if b.CodeOn.InPlace {
			args["noWorktree"] = true
		}
	case task.Machine != nil:
		args["machine"], args["engineThere"], args["sentBefore"] = task.Machine.ID, true, true
	}
	p.create(f, "task.spawn", args)
}

// create sends a write that makes sessions and follows them.
func (p *page) create(f *form, op string, args map[string]any) {
	f.busy.Set(true)
	f.err.Set("")
	go func() {
		var reply started
		// No deadline: a write that times out here may still land.
		err := p.app.Client.Request(context.Background(), op, args, &reply)
		id := firstID(reply.TaskIDs)
		if err == nil && id == "" && reply.PendingStartID != "" {
			id, err = p.waitPending(reply.PendingStartID)
		}
		p.app.Post(func() {
			group, partial := partialRound(err)
			if err != nil && !partial {
				p.failed(f, err, errorText(err))
				return
			}
			f.busy.Set(false)
			here := p.onScreen(f)
			f.picker.Keep()
			p.forget(f)
			p.app.RefreshTasks()
			if partial {
				kit.Toast(p.ctx, "error", errorText(err))
			} else {
				group = reply.GroupID
				if reply.ForkRefused != "" {
					kit.Toast(p.ctx, "", fmt.Sprintf(peek("continuechat.forkLeftBehind"), reply.ForkRefused))
				}
			}
			// Someone who has moved on is not pulled to the new session.
			if here {
				p.follow(id, group, 25)
			}
		})
	}()
}

func (p *page) onScreen(f *form) bool {
	return p.app.Page.Peek() == state.ContinuePage && p.current() == f
}

// failed runs on the UI thread. An unknown outcome locks the button: nothing is
// sent again by itself.
func (p *page) failed(f *form, err error, msg string) {
	f.busy.Set(false)
	unsure := peek("continuechat.uncertain")
	if f.kind() == state.ContinueHandoff {
		unsure = peek("continuechat.handoffUnconfirmed")
	}
	switch {
	case engineStartFailed(err):
		f.uncertain.Set(true)
		msg += "\n" + unsure
	case errors.Is(err, errUnsure) || kit.Uncertain(err):
		f.uncertain.Set(true)
		msg = unsure
	}
	f.err.Set(msg)
	if !p.onScreen(f) {
		kit.Toast(p.ctx, "error", msg)
	}
}

// follow opens the new session, or the round's compare view, once it is listed.
func (p *page) follow(id, group string, tries int) {
	for _, t := range p.app.Tasks.Peek() {
		if group != "" && t.Group == group {
			p.app.Select(t.ID)
			p.app.Page.Set("compare")
			return
		}
		if group == "" && t.ID == id {
			break
		}
	}
	listed := false
	for _, t := range p.app.Tasks.Peek() {
		listed = listed || t.ID == id
	}
	if listed && group == "" || tries == 0 {
		if id != "" {
			p.app.Select(id)
		} else {
			p.app.Page.Set("")
		}
		return
	}
	time.AfterFunc(200*time.Millisecond, func() {
		p.app.Post(func() { p.follow(id, group, tries-1) })
	})
}

func (p *page) handoff(f *form, set feature.EngineSet) {
	prompt := withRefs(f.prompt.Peek(), f.files.Peek())
	if strings.TrimSpace(prompt) == "" {
		return
	}
	args := map[string]any{"taskId": f.c.TaskID, "kind": "handoff", "prompt": prompt}
	pins(args, set)
	if f.replace {
		args["replaceTab"] = f.c.TabID
	}
	f.busy.Set(true)
	f.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply struct {
			TabID string `json:"tabId"`
		}
		err := p.app.Client.Request(ctx, "tab.new", args, &reply)
		p.app.Post(func() {
			if err != nil {
				// A refusal is certain; only say "check the session" when it is not.
				p.failed(f, err, errorText(err))
				return
			}
			f.busy.Set(false)
			here := p.onScreen(f)
			f.picker.Keep()
			p.forget(f)
			if !here {
				return
			}
			p.app.Select(f.c.TaskID)
			if reply.TabID != "" {
				p.hooks.SelectTab(p.app, p.reg, f.c.TaskID, reply.TabID)
			}
		})
	}()
}

func partialRound(err error) (string, bool) {
	var api *bridge.APIError
	if !errors.As(err, &api) || api.Code != "PARTIAL_FANOUT" {
		return "", false
	}
	var body struct {
		GroupID string `json:"groupId"`
		Detail  struct {
			GroupID string `json:"groupId"`
		} `json:"detail"`
	}
	_ = json.Unmarshal(api.Detail, &body)
	if body.Detail.GroupID != "" {
		return body.Detail.GroupID, true
	}
	return body.GroupID, body.GroupID != ""
}

func firstID(ids []string) string {
	for _, id := range ids {
		if strings.TrimSpace(id) != "" {
			return id
		}
	}
	return ""
}

// waitPending resolves a queued start to its session. Off the UI thread.
func (p *page) waitPending(id string) (string, error) {
	for i, failures := 0, 0; i < 600; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		var list struct {
			Starts []struct {
				ID    string `json:"id"`
				Error string `json:"error"`
			} `json:"starts"`
			Started map[string]string `json:"started"`
		}
		err := p.app.Client.Request(ctx, "pendingStart.list", nil, &list)
		cancel()
		switch {
		case err != nil:
			if failures++; failures > 4 {
				return "", errUnsure
			}
		case list.Started[id] != "":
			return list.Started[id], nil
		default:
			for _, st := range list.Starts {
				if st.ID == id && st.Error != "" {
					return "", errors.New(st.Error)
				}
			}
		}
		time.Sleep(time.Second)
	}
	return "", errUnsure
}
