package routines

import (
	"context"
	"encoding/json"
	"maps"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type Model struct {
	app     *state.App
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())
	noFetch bool
	ctx     *ui.Context

	listBusy   bool
	stopPoll   func()
	runsSeq    int
	previewSeq int
	reposBusy  bool
	inFlight   map[string]bool

	Loaded   *ui.Signal[bool]
	List     *ui.Signal[RoutinesReply]
	LoadErr  *ui.Signal[string]
	Selected *ui.Signal[string]
	Filter   *ui.Signal[int]
	Busy     *ui.Signal[map[string]bool]
	Notice   *ui.Signal[string]

	Runs       *ui.Signal[[]Run]
	RunsFor    *ui.Signal[string]
	RunsLoaded *ui.Signal[bool]
	RunsErr    *ui.Signal[string]

	Engines *ui.Signal[[]Engine]
	Repos   *ui.Signal[[]string]

	DeleteOpen   *ui.Signal[bool]
	ComposerOpen *ui.Signal[bool]
	ComposerEdit *ui.Signal[string]

	FormName        *ui.Signal[string]
	FormPrompt      *ui.Signal[string]
	FormRepo        *ui.Signal[string]
	FormTargetTask  *ui.Signal[string]
	FormTargetTab   *ui.Signal[string]
	FormMode        *ui.Signal[string]
	FormKind        *ui.Signal[string]
	FormTime        *ui.Signal[string]
	FormDays        *ui.Signal[int]
	FormDay         *ui.Signal[string]
	FormInterval    *ui.Signal[string]
	FormSchedule    *ui.Signal[string]
	FormEventKind   *ui.Signal[string]
	FormEventFilter *ui.Signal[string]
	FormEngine      *ui.Signal[string]
	FormModel       *ui.Signal[string]
	FormEffort      *ui.Signal[string]
	FormInitEngine  *ui.Signal[string]
	FormInitModel   *ui.Signal[string]
	FormInitEffort  *ui.Signal[string]
	FormErr         *ui.Signal[string]
	Preview         *ui.Signal[PreviewReply]
	PreviewErr      *ui.Signal[string]

	ShowAllPrompt *ui.Signal[bool]
	RunFilter     *ui.Signal[string]
	repoTouched   bool
	formKey       string
	formInit      map[any]any
	formAuto      Automation
	drafts        map[string]map[any]any

	EnginePickOpen *ui.Signal[bool]
	PickEngine     *ui.Signal[string]
	PickIndex      *ui.Signal[int]
	PickModel      *ui.Signal[string]
	PickEffort     *ui.Signal[string]
	PickErr        *ui.Signal[string]
}

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "routines",
		Title: func() string { return i18n.Peek("routines.title") },
		Icon:  "repeat",
		View:  View,
	})
}

func newModel(app *state.App) *Model {
	m := &Model{
		app:             app,
		request:         app.Client.Request,
		post:            app.Post,
		inFlight:        map[string]bool{},
		Loaded:          ui.NewSignal(false),
		List:            ui.NewSignalFunc(RoutinesReply{}, nil),
		LoadErr:         ui.NewSignal(""),
		Selected:        ui.NewSignal(""),
		Filter:          ui.NewSignal(0),
		Busy:            ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		Notice:          ui.NewSignal(""),
		Runs:            ui.NewSignalFunc([]Run(nil), nil),
		RunsFor:         ui.NewSignal(""),
		RunsLoaded:      ui.NewSignal(false),
		RunsErr:         ui.NewSignal(""),
		Engines:         ui.NewSignalFunc([]Engine(nil), nil),
		Repos:           ui.NewSignalFunc([]string(nil), slicesEqual),
		DeleteOpen:      ui.NewSignal(false),
		drafts:          map[string]map[any]any{},
		ComposerOpen:    ui.NewSignal(false),
		ComposerEdit:    ui.NewSignal(""),
		FormName:        ui.NewSignal(""),
		FormPrompt:      ui.NewSignal(""),
		FormRepo:        ui.NewSignal(""),
		FormTargetTask:  ui.NewSignal(""),
		FormTargetTab:   ui.NewSignal("tab-1"),
		FormMode:        ui.NewSignal("schedule"),
		FormKind:        ui.NewSignal("weekdays"),
		FormTime:        ui.NewSignal("09:00"),
		FormDays:        ui.NewSignal(weekdayMask(1, 2, 3, 4, 5)),
		FormDay:         ui.NewSignal("1"),
		FormInterval:    ui.NewSignal("2 hour"),
		FormSchedule:    ui.NewSignal("0 9 * * MON-FRI"),
		FormEventKind:   ui.NewSignal("ci_failed"),
		FormEventFilter: ui.NewSignal(""),
		FormEngine:      ui.NewSignal(""),
		FormModel:       ui.NewSignal(""),
		FormEffort:      ui.NewSignal(""),
		FormInitEngine:  ui.NewSignal(""),
		FormInitModel:   ui.NewSignal(""),
		FormInitEffort:  ui.NewSignal(""),
		FormErr:         ui.NewSignal(""),
		Preview:         ui.NewSignalFunc(PreviewReply{}, previewEqual),
		PreviewErr:      ui.NewSignal(""),
		ShowAllPrompt:   ui.NewSignal(false),
		RunFilter:       ui.NewSignal(""),
		EnginePickOpen:  ui.NewSignal(false),
		PickEngine:      ui.NewSignal(""),
		PickIndex:       ui.NewSignal(0),
		PickModel:       ui.NewSignal(""),
		PickEffort:      ui.NewSignal(""),
		PickErr:         ui.NewSignal(""),
	}
	app.Client.On("tasks", func(json.RawMessage) {
		app.Post(func() { m.ensureTarget() })
	})
	app.Client.OnOpen(func() {
		go func() {
			m.Refresh()
			m.FetchEngines()
		}()
	})
	return m
}

func slicesEqual(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func previewEqual(a, b PreviewReply) bool {
	if a.TimeZone != b.TimeZone || a.Computer != b.Computer || len(a.Runs) != len(b.Runs) {
		return false
	}
	for i := range a.Runs {
		if a.Runs[i] != b.Runs[i] {
			return false
		}
	}
	return true
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) claim(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.inFlight[key] {
		return false
	}
	m.inFlight[key] = true
	return true
}

func (m *Model) release(key string) {
	m.mu.Lock()
	delete(m.inFlight, key)
	m.mu.Unlock()
}

func (m *Model) inFlightNow(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.inFlight[key]
}

func (m *Model) setBusy(key string, on bool) {
	m.Busy.Update(func(old map[string]bool) map[string]bool {
		next := maps.Clone(old)
		if next == nil {
			next = map[string]bool{}
		}
		if on {
			next[key] = true
		} else {
			delete(next, key)
		}
		return next
	})
}

func (m *Model) BusyKey(key string) bool { return m.Busy.Get()[key] }

func (m *Model) Refresh() {
	if !m.app.IsOpen() {
		return
	}
	m.mu.Lock()
	if m.listBusy {
		m.mu.Unlock()
		return
	}
	m.listBusy = true
	m.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply RoutinesReply
		err := m.do(ctx, "routine.list", map[string]any{}, &reply)
		m.post(func() {
			m.mu.Lock()
			m.listBusy = false
			m.mu.Unlock()
			if err != nil {
				m.LoadErr.Set(kit.ErrorText(err))
				if !m.Loaded.Peek() {
					m.Loaded.Set(true)
				}
				return
			}
			m.LoadErr.Set("")
			m.Loaded.Set(true)
			m.List.Set(reply)
			m.ensureSelection()
		})
	}()
}

func (m *Model) Select(id string) {
	if m.Selected.Peek() == id {
		return
	}
	m.Selected.Set(id)
	m.Notice.Set("")
	m.ShowAllPrompt.Set(false)
	m.RunFilter.Set("")
	m.RefreshRuns(id)
}

func (m *Model) SetFilter(f int) {
	m.Filter.Set(f)
	m.ensureSelection()
}

func (m *Model) ensureSelection() {
	rows := VisibleRows(m.List.Peek(), m.Filter.Peek())
	cur := m.Selected.Peek()
	for _, a := range rows {
		if a.ID == cur {
			return
		}
	}
	if len(rows) > 0 {
		m.Selected.Set(rows[0].ID)
		m.Notice.Set("")
		m.ShowAllPrompt.Set(false)
		m.RefreshRuns(rows[0].ID)
	} else if cur != "" {
		m.Selected.Set("")
		m.Runs.Set(nil)
		m.RunsFor.Set("")
		m.RunsLoaded.Set(false)
		m.RunsErr.Set("")
	}
}

func (m *Model) RefreshRuns(id string) {
	if id == "" {
		m.Runs.Set(nil)
		m.RunsFor.Set("")
		m.RunsLoaded.Set(false)
		m.RunsErr.Set("")
		return
	}
	m.mu.Lock()
	m.runsSeq++
	seq := m.runsSeq
	m.mu.Unlock()
	m.RunsFor.Set(id)
	m.RunsLoaded.Set(false)
	if !m.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply RunsReply
		err := m.do(ctx, "routine.runs", map[string]any{"id": id}, &reply)
		m.post(func() {
			m.mu.Lock()
			same := seq == m.runsSeq
			m.mu.Unlock()
			if !same || m.Selected.Peek() != id {
				return
			}
			m.RunsLoaded.Set(true)
			if err != nil {
				m.RunsErr.Set(kit.ErrorText(err))
				return
			}
			m.RunsErr.Set("")
			m.Runs.Set(reply.Runs)
		})
	}()
}

func (m *Model) FetchEngines() {
	if !m.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Engines []Engine `json:"engines"`
		}
		if err := m.do(ctx, "engines.list", map[string]any{"all": true}, &reply); err != nil {
			return
		}
		for i := range reply.Engines {
			reply.Engines[i].mark = icons.ParseEngineIcon(reply.Engines[i].Icon)
		}
		m.post(func() { m.Engines.Set(reply.Engines) })
	}()
}

func (m *Model) FetchRepos() {
	if !m.app.IsOpen() {
		return
	}
	m.mu.Lock()
	if m.reposBusy {
		m.mu.Unlock()
		return
	}
	m.reposBusy = true
	m.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Repos []string `json:"repos"`
		}
		err := m.do(ctx, "repos.list", map[string]any{}, &reply)
		m.post(func() {
			m.mu.Lock()
			m.reposBusy = false
			m.mu.Unlock()
			if err != nil {
				return
			}
			repos := mergeRepos(reply.Repos, m.taskRepos())
			m.Repos.Set(repos)
			if m.ComposerOpen.Peek() && m.ComposerEdit.Peek() == "" && m.FormRepo.Peek() == "" && !m.repoTouched && len(repos) > 0 {
				m.FormRepo.Set(repos[0])
				m.formInit[m.FormRepo] = repos[0]
			}
		})
	}()
}

// taskRepos are the workspaces tasks run in; bots' homes and folderless
// sessions are not ones.
func (m *Model) taskRepos() []string {
	var out []string
	for _, t := range m.app.Tasks.Peek() {
		if t.Connector == "bot" || t.Connector == "bot-chat" || t.Kind == "dir" && t.NoProject {
			continue
		}
		out = append(out, t.Repo)
	}
	return out
}

// mergeRepos keeps the first spelling of each local repo, in the order given.
func mergeRepos(saved, fromTasks []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, r := range append(append([]string(nil), saved...), fromTasks...) {
		r = strings.TrimSpace(r)
		key := strings.TrimRight(r, "/")
		if rest, ok := strings.CutPrefix(key, "/private/"); ok {
			key = "/" + rest
		}
		if r == "" || strings.HasPrefix(r, "ssh://") || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, r)
	}
	return out
}

// StartPoll refreshes on the UI thread while the page shows in a visible window.
func (m *Model) StartPoll() {
	if m.ctx == nil {
		return
	}
	if m.stopPoll != nil {
		m.stopPoll()
	}
	m.stopPoll = m.ctx.After(5*time.Second, func() {
		m.stopPoll = nil
		if m.app.Page.Peek() != "routines" {
			return
		}
		if !m.ctx.WindowHidden().Peek() {
			m.Refresh()
			if id := m.Selected.Peek(); id != "" {
				m.RefreshRuns(id)
			}
		}
		m.StartPoll()
	})
}

func (m *Model) routineByID(id string) (Automation, bool) {
	for _, a := range m.List.Peek().Automations {
		if a.ID == id {
			return a, true
		}
	}
	return Automation{}, false
}

func (m *Model) SelectedRoutine() (Automation, bool) {
	return m.routineByID(m.Selected.Get())
}
