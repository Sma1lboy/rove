package continuechat

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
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

type draft struct {
	prompt   string
	base     string
	engine   string
	attempts int
}

type dialogState struct {
	open      *ui.Signal[bool]
	mode      *ui.Signal[dialogMode]
	taskID    *ui.Signal[string]
	prompt    *ui.Signal[string]
	base      *ui.Signal[string]
	engine    *ui.Signal[string]
	engines   *ui.Signal[[]engineChoice]
	attempts  *ui.Signal[int]
	busy      *ui.Signal[bool]
	loading   *ui.Signal[bool]
	err       *ui.Signal[string]
	brief     *ui.Signal[*rerunBrief]
	uncertain *ui.Signal[bool]

	preferred string
	drafts    map[string]draft
	ctx       *ui.Context
	request   func(context.Context, string, any, any) error
	post      func(func())
}

var states sync.Map

func stateFor(app *state.App) *dialogState {
	if v, ok := states.Load(app); ok {
		return v.(*dialogState)
	}
	d := &dialogState{
		open: ui.NewSignal(false), mode: ui.NewSignal(dialogMode(0)), taskID: ui.NewSignal(""),
		prompt: ui.NewSignal(""), base: ui.NewSignal(""), engine: ui.NewSignal(""),
		engines:  ui.NewSignalFunc([]engineChoice(nil), func(a, b []engineChoice) bool { return slices.Equal(a, b) }),
		attempts: ui.NewSignal(1), busy: ui.NewSignal(false), loading: ui.NewSignal(false),
		err: ui.NewSignal(""), brief: ui.NewSignal[*rerunBrief](nil), uncertain: ui.NewSignal(false),
		drafts:  map[string]draft{},
		request: app.Client.Request, post: app.Post,
	}
	actual, _ := states.LoadOrStore(app, d)
	return actual.(*dialogState)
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

func (d *dialogState) draftKey() string {
	return fmt.Sprintf("%d:%s", d.mode.Peek(), d.taskID.Peek())
}

func (d *dialogState) keepDraft() {
	if d.taskID.Peek() == "" {
		return
	}
	d.drafts[d.draftKey()] = draft{d.prompt.Peek(), d.base.Peek(), d.engine.Peek(), d.attempts.Peek()}
}

func (d *dialogState) reset(mode dialogMode, taskID, base string) {
	d.keepDraft()
	d.mode.Set(mode)
	d.taskID.Set(taskID)
	kept, ok := d.drafts[d.draftKey()]
	if !ok {
		kept = draft{base: base, attempts: 1}
	}
	d.prompt.Set(kept.prompt)
	d.base.Set(kept.base)
	d.engine.Set(kept.engine)
	d.attempts.Set(kept.attempts)
	d.brief.Set(nil)
	d.busy.Set(false)
	d.loading.Set(mode == modeRunAgain)
	d.uncertain.Set(false)
	d.err.Set("")
	d.open.Set(true)
}

func OpenFork(app *state.App, taskID string) {
	task, ok := taskByID(app, taskID)
	if !ok {
		return
	}
	d := stateFor(app)
	if d.busy.Peek() {
		d.open.Set(true)
		return
	}
	d.reset(modeFork, taskID, defaultBase(task))
	go d.loadEngines("")
}

func OpenRunAgain(app *state.App, taskID string) {
	if _, ok := taskByID(app, taskID); !ok {
		return
	}
	d := stateFor(app)
	if d.busy.Peek() {
		d.open.Set(true)
		return
	}
	d.reset(modeRunAgain, taskID, "")
	go d.loadBrief(taskID)
}

func (d *dialogState) close() {
	if d.busy.Peek() {
		return
	}
	d.keepDraft()
	d.open.Set(false)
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
			d.err.Set(bridge.ErrorText(err))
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
