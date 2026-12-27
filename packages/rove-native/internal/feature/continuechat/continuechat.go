// Package continuechat is the page that carries a conversation on: fork into a
// new worktree, run the brief again, or hand the tab to another engine.
package continuechat

import (
	"fmt"
	"slices"
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// Hooks is what the page shows but does not own: the composer's engine menu and
// attachments, the new-session plate, and the workspace's tab switch.
type Hooks struct {
	Picker      func(*state.App) feature.EnginePicker
	Files       func(*state.App, feature.ComposerHandle)
	Attach      func(*state.App, feature.ComposerHandle)
	Drop        func(*state.App, feature.ComposerHandle, []string)
	Paste       func(*state.App, feature.ComposerHandle) bool
	Pending     func(*state.App, feature.ComposerHandle) int
	Uploaded    func(*state.App, feature.ComposerHandle, func(ok bool))
	Failure     func(app *state.App, raw string, local bool) bool
	DropPending func(*state.App, feature.ComposerHandle)
	Plate       func(*state.App)
	SelectTab   func(app *state.App, r *feature.Registry, taskID, tabID string)
}

// form is one continuation being written. It is its own draft: leaving the page
// keeps it, cancelling or starting drops it.
type form struct {
	key string
	c   state.Continue

	prompt, base    *ui.Signal[string]
	attempts        *ui.Signal[int]
	files           *ui.Signal[[]feature.Attachment]
	brief           *ui.Signal[*rerunBrief]
	busy, uncertain *ui.Signal[bool]
	loading         *ui.Signal[bool]
	status          *ui.Signal[string] // handoff brief: "missing" or "failed"
	err             *ui.Signal[string]
	waiting         *ui.Signal[bool]   // sends once the uploads finish
	failure         *ui.Signal[string] // why the engine did not start, raw

	// Written by the one write in flight.
	resume    map[string]resumeAt
	canResume bool

	message   ui.TextAreaElement
	baseInput ui.TextInputElement
	attemptEl ui.Element

	picker  feature.EnginePicker
	replace bool
	source  string // handoff: "engine · session"
	avoid   string // handoff: the source tab's protocol
	seq     int
	nextID  int
}

type page struct {
	app   *state.App
	reg   *feature.Registry
	hooks Hooks
	ctx   *ui.Context
	key   *ui.Signal[string]
	forms map[string]*form
}

var pages sync.Map

func Register(r *feature.Registry, hooks Hooks) {
	r.AddPage(feature.Page{
		ID:      state.ContinuePage,
		Title:   func() string { return i18n.Peek("continuechat.page") },
		Icon:    "git-fork",
		View:    func(app *state.App, reg *feature.Registry) { pageFor(app, reg, hooks).view() },
		Visible: func(app *state.App) bool { return app.Page.Get() == state.ContinuePage },
	})
}

func pageFor(app *state.App, reg *feature.Registry, hooks Hooks) *page {
	if v, ok := pages.Load(app); ok {
		return v.(*page)
	}
	p := &page{app: app, reg: reg, hooks: hooks, key: ui.NewSignal(""), forms: map[string]*form{}}
	pages.Store(app, p)
	app.Client.OnOpen(func() {
		app.Post(func() {
			if f := p.current(); f != nil {
				f.picker.Refresh()
				if f.unread() {
					p.load(f)
				}
			}
		})
	})
	return p
}

func (f *form) kind() state.ContinueKind { return f.c.Kind }

func keyOf(c state.Continue) string { return fmt.Sprintf("%d:%s:%s", c.Kind, c.TaskID, c.TabID) }

func (p *page) current() *form { return p.forms[p.key.Peek()] }

func (p *page) task(id string) (bridge.TaskRow, bool) {
	for _, t := range p.app.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

// show puts the form for c on the page, keeping what was typed into it before.
func (p *page) show(c state.Continue) {
	if c.Kind == 0 {
		return
	}
	key := keyOf(c)
	if old := p.forms[key]; old != nil && old.c != c {
		old.c = c
		old.pick()
	}
	if key == p.key.Peek() && p.forms[key] != nil {
		return
	}
	f := p.forms[key]
	fresh := f == nil
	if fresh {
		f = &form{
			key: key, c: c,
			prompt: ui.NewSignal(""), base: ui.NewSignal(""), attempts: ui.NewSignal(1),
			files: ui.NewSignalFunc([]feature.Attachment(nil), slices.Equal),
			brief: ui.NewSignal[*rerunBrief](nil), busy: ui.NewSignal(false), uncertain: ui.NewSignal(false),
			loading: ui.NewSignal(false), status: ui.NewSignal(""), err: ui.NewSignal(""),
			waiting: ui.NewSignal(false), failure: ui.NewSignal(""), resume: map[string]resumeAt{},
			picker: p.hooks.Picker(p.app),
		}
		task, _ := p.task(c.TaskID)
		machine := machineOf(task)
		switch c.Kind {
		case state.ContinueFork:
			f.base.Set(branchOf(task))
		case state.ContinueHandoff:
			// The new tab runs beside the source, so no machine list and not its protocol.
			machine = ""
			if task.Engine != nil {
				f.avoid = task.Engine.ID
			}
		}
		f.picker.Reset(feature.EngineSet{}, f.avoid, machine)
		f.pick()
		p.forms[key] = f
	}
	p.key.Set(key)
	if !fresh {
		f.picker.Refresh()
	}
	if fresh || f.unread() {
		p.load(f)
	}
}

// pick selects the engine the form was opened with; a chosen one is not avoided.
func (f *form) pick() {
	if f.c.Engine != "" {
		f.avoid = ""
		f.picker.Reset(feature.EngineSet{Engine: f.c.Engine, Model: f.c.Model, Effort: f.c.Effort}, "", "")
	}
}

// unread: what the form shows is still missing and nothing is fetching it.
func (f *form) unread() bool {
	if f.loading.Peek() {
		return false
	}
	return f.status.Peek() == "failed" || f.briefed() && f.brief.Peek() == nil
}

// handle lends the form to the composer's attachment code.
func (p *page) handle(f *form) feature.ComposerHandle {
	tab := "continue:" + f.key
	return feature.ComposerHandle{
		TaskID:      func() string { return f.c.TaskID },
		TabID:       func() string { return tab },
		Attachments: f.files.Get,
		AddAttachmentForTab: func(_, _ string, a feature.Attachment) {
			f.nextID++
			a.ID = fmt.Sprintf("%s#%d", f.key, f.nextID)
			f.files.Set(append(slices.Clone(f.files.Peek()), a))
		},
		RemoveAttachment: func(id string) {
			f.files.Set(slices.DeleteFunc(slices.Clone(f.files.Peek()), func(a feature.Attachment) bool { return a.ID == id }))
		},
	}
}

// briefed forms start from the session's saved brief.
func (f *form) briefed() bool {
	return f.kind() == state.ContinueRunAgain || f.kind() == state.ContinueRetry
}

func (f *form) typed() bool {
	if b := f.brief.Peek(); f.kind() == state.ContinueRetry && b != nil {
		return f.prompt.Peek() != b.Prompt || len(f.files.Peek()) > 0
	}
	// A handoff's brief is loaded, not typed, so it is not worth keeping a toast for.
	return f.kind() != state.ContinueHandoff && strings.TrimSpace(f.prompt.Peek()) != "" || len(f.files.Peek()) > 0
}

// leave is Escape: the draft stays for the next visit.
func (p *page) leave() {
	f := p.current()
	if f != nil && f.busy.Peek() {
		return
	}
	if f != nil {
		f.waiting.Set(false)
	}
	p.app.Page.Set("")
}

// cancel drops the draft and offers it back once.
func (p *page) cancel() {
	f := p.current()
	if f == nil {
		p.app.Page.Set("")
		return
	}
	if f.busy.Peek() {
		return
	}
	f.waiting.Set(false)
	kept := f.typed() || p.hooks.Pending(p.app, p.handle(f)) > 0
	p.forget(f)
	p.app.Page.Set("")
	if kept {
		kit.ToastAction(p.ctx, "", i18n.Peek("continuechat.dropped"), i18n.Peek("continuechat.restore"), func() {
			if p.forms[f.key] == nil {
				p.forms[f.key] = f
			}
			p.key.Set(f.key)
			p.app.Page.Set(state.ContinuePage)
		})
	}
}

func (p *page) forget(f *form) {
	if p.forms[f.key] != f {
		return
	}
	delete(p.forms, f.key)
	if p.key.Peek() == f.key {
		p.key.Set("")
	}
}
