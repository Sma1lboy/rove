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

	ExtraRepos []struct {
		Repo    string `json:"repo"`
		BaseRef string `json:"baseRef,omitempty"`
	} `json:"extraRepos"`
}

// started is what tab.forkTask and task.spawn answer with.
type started struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	ForkRefused    string   `json:"forkRefused"`
	PendingStartID string   `json:"pendingStartId"`

	// What task.openScratch, task.openCheckout, tab.new and tab.send answer.
	TaskID    string `json:"taskId"`
	TabID     string `json:"tabId"`
	Delivered *bool  `json:"delivered"`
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
	if f.busy.Get() || f.waiting.Get() || f.uncertain.Get() || f.loading.Get() || p.offline() {
		return true
	}
	empty := strings.TrimSpace(f.prompt.Get()) == "" && len(f.files.Get()) == 0 && p.hooks.Pending(p.app, p.handle(f)) == 0
	switch f.kind() {
	case state.ContinueRunAgain:
		b := f.brief.Get()
		return b == nil || strings.TrimSpace(b.Prompt) == ""
	case state.ContinueRetry:
		return empty || f.brief.Get() == nil
	case state.ContinueHandoff:
		return empty || f.picker.Set().Engine == "" || !f.picker.Ready()
	}
	return empty
}

// submit is the only place the page writes. It does nothing while an earlier
// write has no known outcome.
func (p *page) submit(f *form) {
	if f.busy.Peek() || f.waiting.Peek() || f.uncertain.Peek() || f.loading.Peek() || p.offline() {
		return
	}
	if p.hooks.Pending(p.app, p.handle(f)) > 0 {
		p.sendWhenUploaded(f)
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
	case state.ContinueRetry:
		if b := f.brief.Peek(); b != nil {
			if set.Engine == "" {
				set = wantOf(b)
			}
			p.retry(f, task, set)
		}
	case state.ContinueHandoff:
		if set.Engine == "" || !f.picker.Ready() {
			f.picker.Open()
			return
		}
		p.handoff(f, set)
	}
}

// sendWhenUploaded holds the send until the files are in. Editing, leaving or
// cancelling calls it off.
func (p *page) sendWhenUploaded(f *form) {
	f.waiting.Set(true)
	f.err.Set("")
	p.hooks.Uploaded(p.app, p.handle(f), func(ok bool) {
		if !f.waiting.Peek() {
			return
		}
		f.waiting.Set(false)
		if !ok {
			f.err.Set(peek("continuechat.uploadFailed"))
			return
		}
		if p.onScreen(f) {
			p.submit(f)
		}
	})
}

// retry starts the edited brief where the original ran.
func (p *page) retry(f *form, task bridge.TaskRow, set feature.EngineSet) {
	b := f.brief.Peek()
	prompt := withRefs(strings.TrimSpace(f.prompt.Peek()), f.files.Peek())
	if prompt == "" {
		return
	}
	pick := map[string]any{}
	pins(pick, set)
	with := func(args map[string]any) map[string]any {
		for k, v := range pick {
			args[k] = v
		}
		return args
	}
	repo := b.Repo
	if repo == "" {
		repo = task.Repo
	}
	open := ""
	switch {
	case task.Kind == "dir" && task.NoProject:
		open = "task.openScratch"
	case b.CodeOn == nil && task.Machine == nil && task.Kind != "task":
		open = "task.openCheckout"
	}
	if open != "" {
		args := with(map[string]any{})
		if open == "task.openCheckout" {
			args["repo"] = repo
		}
		p.create(f, func() (started, error) {
			var opened started
			if err := p.write(f, open, args, &opened); err != nil {
				return opened, err
			}
			if opened.TaskID == "" {
				return opened, errUnsure
			}
			var tab started
			err := p.write(f, "tab.new", with(map[string]any{"taskId": opened.TaskID, "kind": "engine", "prompt": prompt}), &tab)
			return started{TaskIDs: []string{opened.TaskID}}, err
		})
		return
	}
	args := with(map[string]any{"repo": repo, "prompt": prompt})
	// The original's launch command, as long as the engine is the same.
	if b.Engine != "" && b.Engine == set.Engine {
		args["commandFrom"] = task.ID
	}
	if base := strings.TrimSpace(f.base.Peek()); base != "" {
		args["baseBranch"] = base
	}
	if len(b.ExtraRepos) > 0 {
		args["extraRepos"] = b.ExtraRepos
	}
	place(args, task, b)
	p.create(f, p.send(f, "task.spawn", args))
}

// place puts a new start on the machine the original ran on.
func place(args map[string]any, task bridge.TaskRow, b *rerunBrief) {
	switch {
	case b.CodeOn != nil:
		args["machine"] = b.CodeOn.Machine
		if b.CodeOn.InPlace {
			args["noWorktree"] = true
		}
	case task.Machine != nil:
		args["machine"], args["engineThere"], args["sentBefore"] = task.Machine.ID, true, true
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
	p.create(f, p.send(f, "tab.forkTask", args))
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
	place(args, task, b)
	p.create(f, p.send(f, "task.spawn", args))
}

func (p *page) send(f *form, op string, args map[string]any) func() (started, error) {
	return func() (started, error) {
		var reply started
		err := p.write(f, op, args, &reply)
		return reply, err
	}
}

func (f *form) begin() {
	f.busy.Set(true)
	f.err.Set("")
	f.failure.Set("")
	f.canResume = false
}

// create runs the writes that make sessions and follows them.
func (p *page) create(f *form, run func() (started, error)) {
	f.begin()
	go func() {
		reply, err := run()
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
			if f.kind() == state.ContinueRetry && err == nil && id != "" {
				p.offerArchive(f.c.TaskID)
			}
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
	detail := detailOf(err)
	switch {
	case engineStartFailed(err):
		// With the session known, the next send goes into it; else it could open a second one.
		if !f.canResume {
			f.uncertain.Set(true)
			msg += "\n" + unsure
		}
		f.failure.Set(string(detail.Failure))
	case errors.Is(err, errUnsure) || kit.Uncertain(err) || detail.TaskID != "" || kit.ErrorCode(err) == "BAD_RESULT":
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
	f.begin()
	go func() {
		var reply started
		err := p.write(f, "tab.new", args, &reply)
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
