package continuechat

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type dialogMode uint8

const (
	modeFork dialogMode = iota + 1
	modeRunAgain
)

type codeOn struct {
	Machine string `json:"machine"`
	InPlace bool   `json:"inPlace"`
}

type rerunMachine struct {
	ID string `json:"id"`
}

type rerunBrief struct {
	Prompt  string        `json:"prompt"`
	Repo    string        `json:"repo"`
	Engine  string        `json:"engine"`
	Model   string        `json:"model"`
	Effort  string        `json:"effort"`
	BaseRef string        `json:"baseRef"`
	CodeOn  *codeOn       `json:"codeOn"`
	Machine *rerunMachine `json:"machine"`
}

type taskGetReply struct {
	Task rerunBrief `json:"task"`
}

type forkReply struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	ForkRefused    string   `json:"forkRefused"`
	PendingStartID string   `json:"pendingStartId"`
}

type spawnReply struct {
	TaskIDs        []string `json:"taskIds"`
	Machine        string   `json:"machine"`
	PendingStartID string   `json:"pendingStartId"`
}

type forkDraft struct {
	prompt, base string
	engine       string
	attempts     int
}

type dialogState struct {
	open      *ui.Signal[bool]
	mode      *ui.Signal[dialogMode]
	taskID    *ui.Signal[string]
	prompt    *ui.Signal[string]
	base      *ui.Signal[string]
	attempts  *ui.Signal[int]
	engine    *ui.Signal[string]
	engines   *ui.Signal[[]engineChoice]
	busy      *ui.Signal[bool]
	loading   *ui.Signal[bool]
	err       *ui.Signal[string]
	brief     *ui.Signal[*rerunBrief]
	uncertain *ui.Signal[bool]

	drafts map[string]forkDraft
	ctx    *ui.Context

	request func(context.Context, string, any, any) error
	post    func(func())
}

var states sync.Map

func stateFor(app *state.App) *dialogState {
	if v, ok := states.Load(app); ok {
		return v.(*dialogState)
	}
	d := &dialogState{
		open: ui.NewSignal(false), mode: ui.NewSignal(dialogMode(0)), taskID: ui.NewSignal(""),
		prompt: ui.NewSignal(""), base: ui.NewSignal(""), attempts: ui.NewSignal(1),
		engine: ui.NewSignal(""), engines: ui.NewSignalFunc([]engineChoice(nil), slices.Equal[[]engineChoice]),
		busy: ui.NewSignal(false), loading: ui.NewSignal(false), err: ui.NewSignal(""),
		brief: ui.NewSignal[*rerunBrief](nil), uncertain: ui.NewSignal(false),
		drafts: map[string]forkDraft{},
	}
	actual, _ := states.LoadOrStore(app, d)
	d = actual.(*dialogState)
	if d.request == nil {
		d.request = app.Client.Request
	}
	if d.post == nil {
		d.post = app.Post
	}
	return d
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	for _, t := range app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func defaultBase(task bridge.TaskRow) string {
	if strings.TrimSpace(task.Branch) != "" {
		return task.Branch
	}
	if strings.TrimSpace(task.BaseRef) != "" {
		return task.BaseRef
	}
	return "main"
}

// reopen shows a request still in flight again instead of letting it be sent twice.
func (d *dialogState) reopen() bool {
	if d.busy.Peek() {
		d.open.Set(true)
		return true
	}
	d.keepDraft()
	return false
}

// keepDraft holds what was typed, so closing the dialog loses nothing.
func (d *dialogState) keepDraft() {
	if d.mode.Peek() == modeFork {
		d.drafts[d.taskID.Peek()] = forkDraft{d.prompt.Peek(), d.base.Peek(), d.engine.Peek(), d.attempts.Peek()}
	}
}

func (d *dialogState) reset(mode dialogMode, taskID string) {
	d.mode.Set(mode)
	d.taskID.Set(taskID)
	d.prompt.Set("")
	d.base.Set("")
	d.attempts.Set(1)
	d.engine.Set("")
	d.brief.Set(nil)
	d.loading.Set(mode == modeRunAgain)
	d.uncertain.Set(false)
	d.err.Set("")
	d.open.Set(true)
}

func OpenFork(app *state.App, taskID string) {
	task, ok := taskByID(app, taskID)
	d := stateFor(app)
	if !ok || d.reopen() {
		return
	}
	d.reset(modeFork, taskID)
	d.base.Set(defaultBase(task))
	if kept, ok := d.drafts[taskID]; ok {
		d.prompt.Set(kept.prompt)
		d.base.Set(kept.base)
		d.attempts.Set(kept.attempts)
		d.engine.Set(kept.engine)
	}
	want := ""
	if task.Engine != nil {
		want = task.Engine.ID
	}
	go d.loadEngines(want)
}

func OpenRunAgain(app *state.App, taskID string) {
	_, ok := taskByID(app, taskID)
	d := stateFor(app)
	if !ok || d.reopen() {
		return
	}
	d.reset(modeRunAgain, taskID)
	go d.loadBrief(taskID)
}

func (d *dialogState) loadBrief(taskID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply taskGetReply
	err := d.request(ctx, "task.get", map[string]any{"taskId": taskID, "rerun": true}, &reply)
	d.post(func() {
		if d.taskID.Peek() != taskID || d.mode.Peek() != modeRunAgain {
			return
		}
		d.loading.Set(false)
		if err != nil {
			d.err.Set(kit.ErrorText(err))
			return
		}
		brief := reply.Task
		go d.loadEngines(brief.Engine)
		if strings.TrimSpace(brief.Prompt) == "" {
			d.err.Set(i18n.Peek("continuechat.runAgainNoPrompt"))
			return
		}
		d.brief.Set(&brief)
		d.base.Set(brief.BaseRef)
	})
}
