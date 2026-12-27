package terminal

import (
	"slices"
	"sync"
	"time"

	myterm "github.com/egoist/mygo/plugins/terminal"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type active struct {
	term   *myterm.Terminal
	dock   *dock
	cursor cursorLook
}

type pane struct {
	m      *manager
	app    *state.App
	taskID string
	tabID  string
	leaf   string
	key    paneKey
	s      *tabSession
	focus  func() bool

	Phase         *ui.Signal[Phase]
	Notice        *ui.Signal[Notice]
	Tail          *ui.Signal[[]string]
	Held          *ui.Signal[Held]
	Term          *ui.Signal[*myterm.Terminal]
	EngineExited  *ui.Signal[bool]
	SearchOpen    *ui.Signal[bool]
	SearchQuery   *ui.Signal[string]
	SearchStatus  *ui.Signal[myterm.SearchStatus]
	Scrolled      *ui.Signal[int]
	Focused       *ui.Signal[bool]
	Reopening     *ui.Signal[bool]
	TabKind       *ui.Signal[string]
	Failure       *ui.Signal[*StartFailure]
	ExitCode      *ui.Signal[int]
	Resuming      *ui.Signal[bool]
	RateLimited   *ui.Signal[float64]
	RateDismiss   *ui.Signal[float64]
	QuoteSelected *ui.Signal[bool]

	palette     theme.Palette
	ready       bool
	needRev     int
	focusNext   bool
	shown       string
	exited      bool
	resetting   bool
	gen         int
	seqTail     int
	closed      bool
	parked      bool
	parkedAt    time.Time
	parkTimer   *time.Timer
	scrollTimer *time.Timer
	termEl      ui.Element
	searchEl    ui.Element

	mu     sync.Mutex
	active *active
}

func newPane(app *state.App, taskID, tabID, leafID string, focus func() bool) *pane {
	m := managerFor(app)
	phase := PhaseLoading
	if taskID == "" {
		phase = PhaseIdle
	} else if tabID == "" {
		phase = PhaseEmpty
	}
	leaf := normLeaf(leafID)
	p := &pane{
		m:             m,
		app:           app,
		taskID:        taskID,
		tabID:         tabID,
		leaf:          leaf,
		key:           paneKey{taskID, tabID, leaf},
		focus:         focus,
		Phase:         ui.NewSignal(phase),
		Notice:        ui.NewSignal(Notice{}),
		Tail:          ui.NewSignalFunc([]string(nil), slices.Equal),
		Held:          ui.NewSignal(Held{}),
		Term:          ui.NewSignal[*myterm.Terminal](nil),
		EngineExited:  ui.NewSignal(false),
		SearchOpen:    ui.NewSignal(false),
		SearchQuery:   ui.NewSignal(""),
		SearchStatus:  ui.NewSignal(myterm.SearchStatus{}),
		Scrolled:      ui.NewSignal(0),
		Focused:       ui.NewSignal(false),
		Reopening:     ui.NewSignal(false),
		TabKind:       ui.NewSignal(""),
		Failure:       ui.NewSignal[*StartFailure](nil),
		ExitCode:      ui.NewSignal(noExitCode),
		Resuming:      ui.NewSignal(false),
		RateLimited:   ui.NewSignal(float64(0)),
		RateDismiss:   ui.NewSignal(float64(0)),
		QuoteSelected: ui.NewSignal(false),
		palette:       app.Palette.Peek(),
	}
	if taskID != "" {
		s := m.session(taskID)
		s.retain()
		p.s = s
		if tabID != "" {
			p.needRev = s.Rev.Peek()
			p.ready = p.needRev > 0
			m.addPane(p)
		}
	}
	return p
}

func acquirePane(m *manager, app *state.App, taskID, tabID, leafID string, focus func() bool) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	if p := m.takeParked(key); p != nil {
		p.focus = focus
		p.termEl = ui.Element{}
		p.searchEl = ui.Element{}
		p.focusNext = focus == nil || focus()
		m.addPane(p)
		return p
	}
	return newPane(app, taskID, tabID, leafID, focus)
}

func View(app *state.App, taskID, tabID string, focus ...func() bool) {
	ViewLeaf(app, taskID, tabID, "", focus...)
}

func ViewLeaf(app *state.App, taskID, tabID, leafID string, focus ...func() bool) {
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	var f func() bool
	if len(focus) > 0 {
		f = focus[0]
	}
	p := acquirePane(managerFor(app), app, taskID, tabID, leafID, f)
	ui.OnCleanup(p.park)
	ui.Watch(app.Palette.Get, func(pal, _ theme.Palette) { p.setPalette(pal) })
	ui.Watch(app.Prefs.Get, func(prefs, _ state.Prefs) {
		p.setFont(prefs)
		p.setCursor(prefs)
	})
	ui.Watch(theme.Mono, func(_, _ string) { p.setFont(app.Prefs.Peek()) })
	p.setFont(app.Prefs.Peek())
	p.setCursor(app.Prefs.Peek())
	if p.s != nil && tabID != "" {
		ui.WatchFunc(func() paneSnap { return p.snapshot() }, func(snap, _ paneSnap) { p.apply(snap) }, snapEqual)
		p.s.refresh(false)
	}
	ui.Watch(p.Focused.Get, func(focused, _ bool) {
		if focused && !p.closed && !p.parked {
			p.m.focusEvent(p)
		}
	})
	p.build(app)
}

func Focus(app *state.App, taskID, tabID string) bool {
	return FocusLeaf(app, taskID, tabID, "")
}

func FocusLeaf(app *state.App, taskID, tabID, leafID string) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil || p.currentActive() == nil {
		return false
	}
	if p.focusTerm() {
		return true
	}
	app.Post(func() { p.focusTerm() })
	return true
}

func OpenSearch(app *state.App, taskID, tabID, leafID string) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil || p.currentActive() == nil {
		return false
	}
	if p.SearchOpen.Peek() {
		p.closeSearch()
		return true
	}
	p.SearchOpen.Set(true)
	if p.SearchQuery.Peek() != "" {
		if term := p.Term.Peek(); term != nil {
			term.Search(p.SearchQuery.Peek())
		}
	}
	if p.searchEl.Valid() {
		p.searchEl.Focus()
	} else {
		app.Post(func() { p.focusSearch() })
	}
	return true
}

func (p *pane) focusSearch() {
	if !p.closed && !p.parked && p.SearchOpen.Peek() && p.searchEl.Valid() {
		p.searchEl.Focus()
	}
}

func (p *pane) closeSearch() {
	if term := p.Term.Peek(); term != nil {
		term.EndSearch()
	}
	p.SearchOpen.Set(false)
	p.SearchStatus.Set(myterm.SearchStatus{})
	if p.parked || p.closed {
		return
	}
	if p.focusTerm() {
		return
	}
	p.app.Post(func() { p.focusTerm() })
}

func (p *pane) focusTerm() bool {
	el := p.termEl
	if !el.Valid() {
		return false
	}
	el.Focus()
	return true
}

func ScrollPage(app *state.App, taskID, tabID, leafID string, direction int) {
	m := managerIf(app)
	if m == nil {
		return
	}
	p := m.activePane(taskID, tabID, leafID)
	if p == nil {
		return
	}
	if term := p.Term.Peek(); term != nil {
		view := term.Viewport()
		term.ScrollToRow(view.Top + direction*view.Rows)
		p.refreshScrolled(p.currentActive())
	}
}
