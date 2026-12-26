package workspace

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Hooks struct {
	TerminalView      func(app *state.App, taskID, tabID, leafID string, focus ...func() bool)
	TerminalFocus     func(app *state.App, taskID, tabID, leafID string) bool
	TerminalSearch    func(app *state.App, taskID, tabID, leafID string) bool
	TerminalSize      func(app *state.App, taskID, tabID, leafID string) (cols, rows int, ok bool)
	TerminalKeys      func(app *state.App, fn func(mods ui.Modifiers, key ui.Key) bool)
	TerminalFocusHook func(app *state.App, fn func(taskID, tabID, leafID string))
	TerminalQuote     func(app *state.App)
	TerminalReattach  func(app *state.App, taskID, tabID, leafID string)
	TerminalResetting func(app *state.App, taskID, tabID, leafID string, on bool)
	Handoff           func(app *state.App, taskID, tabID string)
	PanelButtons      func(app *state.App, r *feature.Registry, bot bool)
	ChatComposer      func(app *state.App, r *feature.Registry, taskID, tabID string, focused func() bool)
	ChatView          func(app *state.App, r *feature.Registry, taskID, tabID string, focused func() bool, onEmpty func())
	WelcomeView       func(app *state.App)
	ChatFocus         func(app *state.App, taskID, tabID string)
	InitialTab        func(app *state.App, taskID string) string
	TabSelected       func(app *state.App, taskID, tabID string)
}

var (
	hooksMu    sync.Mutex
	hooksByReg = map[*feature.Registry]Hooks{}
)

func Register(r *feature.Registry, hooks Hooks) {
	hooksMu.Lock()
	hooksByReg[r] = hooks
	hooksMu.Unlock()
	r.AddPage(feature.Page{
		ID:    "workspace",
		Title: func() string { return i18n.T("workspace.pageTitle") },
		Icon:  "terminal",
		View:  View,
	})
	registerCommands(r)
}

func hooksFor(r *feature.Registry) Hooks {
	hooksMu.Lock()
	defer hooksMu.Unlock()
	return hooksByReg[r]
}

type leafMem struct {
	sig  string
	leaf string
}

type renameTarget struct {
	kind   string
	taskID string
	tabID  string
	leafID string
}

type Model struct {
	app   *state.App
	reg   *feature.Registry
	hooks Hooks

	post    func(func())
	request func(ctx context.Context, op string, args any, out any) error

	tasks map[string]*taskState

	mu              sync.Mutex
	alerts          map[string]paneMem
	SidebarRev      *ui.Signal[int]
	sidebarTabs     map[string][]Tab
	sidebarTried    map[string]bool
	sidebarFetching bool
	ModPanes        *ui.Signal[[]ModPane]
	modsAsked       bool
	leafMem         map[string]leafMem
	keysOnce        bool
	notified        string

	HoverTab *ui.Signal[string]
	Toast    *ui.Signal[string]
	toastSeq int

	RenameOpen  *ui.Signal[bool]
	RenameTitle *ui.Signal[string]
	RenameText  *ui.Signal[string]
	RenameErr   *ui.Signal[string]
	rename      renameTarget

	ConfirmOpen  *ui.Signal[bool]
	ConfirmTitle *ui.Signal[string]
	ConfirmBody  *ui.Signal[string]
	ConfirmLabel *ui.Signal[string]
	confirmFn    func()
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func managerFor(app *state.App, r *feature.Registry) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app, r)
		models[app] = m
	}
	if r != nil {
		m.reg = r
		m.hooks = hooksFor(r)
	}
	return m
}

func managerIf(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	return models[app]
}

func newModel(app *state.App, r *feature.Registry) *Model {
	m := &Model{
		app:          app,
		reg:          r,
		hooks:        hooksFor(r),
		tasks:        map[string]*taskState{},
		alerts:       map[string]paneMem{},
		leafMem:      map[string]leafMem{},
		SidebarRev:   ui.NewSignal(0),
		sidebarTabs:  map[string][]Tab{},
		sidebarTried: map[string]bool{},
		ModPanes:     ui.NewSignalFunc([]ModPane(nil), modPanesEqual),
		HoverTab:     ui.NewSignal(""),
		Toast:        ui.NewSignal(""),
		RenameOpen:   ui.NewSignal(false),
		RenameTitle:  ui.NewSignal(""),
		RenameText:   ui.NewSignal(""),
		RenameErr:    ui.NewSignal(""),
		ConfirmOpen:  ui.NewSignal(false),
		ConfirmTitle: ui.NewSignal(""),
		ConfirmBody:  ui.NewSignal(""),
		ConfirmLabel: ui.NewSignal(""),
	}
	app.Client.On("tabs", func(raw json.RawMessage) {
		var p struct {
			TaskIDs []string `json:"taskIds"`
		}
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		m.dispatch(func() {
			changed := false
			for _, id := range p.TaskIDs {
				delete(m.sidebarTabs, id)
				delete(m.sidebarTried, id)
				changed = true
				ts := m.tasks[id]
				if ts == nil {
					continue
				}
				m.refreshTask(ts, true)
			}
			if changed {
				m.SidebarRev.Set(m.SidebarRev.Peek() + 1)
			}
		})
	})
	app.Client.OnOpen(func() {
		m.dispatch(func() {
			m.sidebarTried = map[string]bool{}
			m.sidebarTabs = map[string][]Tab{}
			m.SidebarRev.Set(m.SidebarRev.Peek() + 1)
			m.modsAsked = false
			for _, ts := range m.tasks {
				m.refreshTask(ts, true)
			}
		})
	})
	return m
}

func (m *Model) dispatch(fn func()) {
	if m.post != nil {
		m.post(fn)
		return
	}
	m.app.Post(fn)
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) toast(msg string) {
	m.toastSeq++
	seq := m.toastSeq
	m.Toast.Set(msg)
	time.AfterFunc(5*time.Second, func() {
		m.dispatch(func() {
			if m.toastSeq == seq {
				m.Toast.Set("")
			}
		})
	})
}

func (m *Model) fail(err error) {
	if tabdata.APICode(err) == "NOT_CONNECTED" {
		return
	}
	m.toast(i18n.Peek("workspace.opFailed") + tabdata.ErrorText(err))
}
