package usage

import (
	"encoding/json"
	"maps"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	receiptDays  = 14
	receiptTurns = 500
	scanPollMS   = 3000
	pollTicks    = 10
	idleTicks    = 20
)

type Model struct {
	app      *state.App
	ctx      *ui.Context
	mu       sync.Mutex
	loading  map[string]bool
	stopPoll func()
	sessScan bool
	statScan bool
	prefGen  int
	dimmed   bool // building inside a stale block, on the UI thread

	Receipt       *ui.Signal[ReceiptData]
	ReceiptErr    *ui.Signal[string]
	ReceiptStale  *ui.Signal[bool]
	ReceiptLoaded *ui.Signal[bool]

	Quota       *ui.Signal[[]QuotaUsage]
	QuotaErr    *ui.Signal[string]
	QuotaStale  *ui.Signal[bool]
	QuotaLoaded *ui.Signal[bool]

	Engines *ui.Signal[[]EngineRow]

	Outcomes       *ui.Signal[*Outcomes]
	OutcomesErr    *ui.Signal[string]
	OutcomesStale  *ui.Signal[bool]
	OutcomesLoaded *ui.Signal[bool]

	Sessions       *ui.Signal[*SessionsData]
	SessionsErr    *ui.Signal[string]
	SessionsStale  *ui.Signal[bool]
	SessionsLoaded *ui.Signal[bool]
	SessionsOld    *ui.Signal[bool]

	Stats        *ui.Signal[*StatsReply]
	StatsErr     *ui.Signal[string]
	StatsStale   *ui.Signal[bool]
	StatsLoaded  *ui.Signal[bool]
	StatsRefused *ui.Signal[bool]

	Show   *ui.Signal[string]
	Masked *ui.Signal[bool]
	Tab    *ui.Signal[string]
	Period *ui.Signal[string]
	Folds  *ui.Signal[map[string]bool]
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "usage",
		Title: func() string { return i18n.Peek("usage.title") },
		Icon:  "gauge",
		View:  View,
	})
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

func newModel(app *state.App) *Model {
	m := &Model{
		app:            app,
		loading:        map[string]bool{},
		Receipt:        ui.NewSignalFunc(ReceiptData{}, nil),
		ReceiptErr:     ui.NewSignal(""),
		ReceiptStale:   ui.NewSignal(false),
		ReceiptLoaded:  ui.NewSignal(false),
		Quota:          ui.NewSignalFunc([]QuotaUsage(nil), nil),
		QuotaErr:       ui.NewSignal(""),
		QuotaStale:     ui.NewSignal(false),
		QuotaLoaded:    ui.NewSignal(false),
		Engines:        ui.NewSignalFunc([]EngineRow(nil), nil),
		Outcomes:       ui.NewSignal[*Outcomes](nil),
		OutcomesErr:    ui.NewSignal(""),
		OutcomesStale:  ui.NewSignal(false),
		OutcomesLoaded: ui.NewSignal(false),
		Sessions:       ui.NewSignal[*SessionsData](nil),
		SessionsErr:    ui.NewSignal(""),
		SessionsStale:  ui.NewSignal(false),
		SessionsLoaded: ui.NewSignal(false),
		SessionsOld:    ui.NewSignal(false),
		Stats:          ui.NewSignal[*StatsReply](nil),
		StatsErr:       ui.NewSignal(""),
		StatsStale:     ui.NewSignal(false),
		StatsLoaded:    ui.NewSignal(false),
		StatsRefused:   ui.NewSignal(false),
		Show:           ui.NewSignal("used"),
		Masked:         ui.NewSignal(false),
		Tab:            ui.NewSignal("receipt"),
		Period:         ui.NewSignal("today"),
		Folds:          ui.NewSignalFunc(map[string]bool{}, maps.Equal),
	}
	app.Client.On("tasks", func(json.RawMessage) {
		app.Post(func() {})
	})
	app.Client.OnOpen(func() {
		app.Post(func() {
			if app.Page.Peek() == "usage" {
				m.ReloadAll()
			}
		})
	})
	return m
}

func (m *Model) begin(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.loading[key] {
		return false
	}
	m.loading[key] = true
	return true
}

func (m *Model) end(key string) {
	m.mu.Lock()
	delete(m.loading, key)
	m.mu.Unlock()
}

func (m *Model) ReloadAll() {
	m.loadPrefs()
	m.loadReceipt()
	m.loadQuota()
	m.loadEngines()
	m.loadOutcomes()
	m.loadSessions()
	m.loadStats()
}

// StartPoll refreshes on the UI thread while the page shows in a visible window.
func (m *Model) StartPoll() {
	if m.ctx == nil {
		return
	}
	if m.stopPoll != nil {
		m.stopPoll()
	}
	m.pollFrom(0)
}

func (m *Model) pollFrom(n int) {
	m.stopPoll = m.ctx.After(scanPollMS*time.Millisecond, func() {
		if m.app.Page.Peek() != "usage" {
			m.stopPoll = nil
			return
		}
		if m.ctx.WindowHidden().Peek() {
			m.pollFrom(n)
			return
		}
		m.mu.Lock()
		scanning := m.sessScan || m.statScan
		m.mu.Unlock()
		if scanning || n%idleTicks == idleTicks-1 {
			if !m.SessionsOld.Peek() {
				m.loadSessions()
			}
			if !m.StatsRefused.Peek() {
				m.loadStats()
			}
		}
		if n%pollTicks == pollTicks-1 {
			m.loadReceipt()
			m.loadQuota()
			m.loadEngines()
			m.loadOutcomes()
		}
		m.pollFrom(n + 1)
	})
}

func (m *Model) setScanRun(flag *bool, on bool) {
	m.mu.Lock()
	*flag = on
	m.mu.Unlock()
}

func (m *Model) SetShow(next string) {
	if next != "used" && next != "left" {
		return
	}
	old := m.Show.Peek()
	if old == next || !m.setPref("usageShow", next) {
		return
	}
	m.Show.Set(next)
	m.savePref("usageShow", next, func() { m.Show.Set(old) })
}

func (m *Model) ToggleMasked() {
	old := m.Masked.Peek()
	next := !old
	if !m.setPref("usageMaskNames", next) {
		return
	}
	m.Masked.Set(next)
	m.savePref("usageMaskNames", next, func() { m.Masked.Set(old) })
}

func (m *Model) setPref(key string, value any) bool {
	m.mu.Lock()
	if m.loading["pref:"+key] {
		m.mu.Unlock()
		return false
	}
	m.loading["pref:"+key] = true
	m.prefGen++
	m.mu.Unlock()
	return true
}

func (m *Model) savePref(key string, value any, revert func()) {
	kit.Go(m.app, 15*time.Second, "prefs.set", map[string]any{"key": key, "value": value}, func(_ json.RawMessage, err error) {
		m.mu.Lock()
		delete(m.loading, "pref:"+key)
		m.mu.Unlock()
		if err != nil {
			revert()
			kit.ToastError(m.ctx, err)
		}
	})
}

func (m *Model) ToggleFold(key string) {
	m.Folds.Update(func(old map[string]bool) map[string]bool {
		next := maps.Clone(old)
		if next == nil {
			next = map[string]bool{}
		}
		if next[key] {
			delete(next, key)
		} else {
			next[key] = true
		}
		return next
	})
}

func (m *Model) Fold(key string) bool {
	return m.Folds.Peek()[key]
}

func (m *Model) SetTab(tab string) {
	if tab != "receipt" && tab != "stats" {
		return
	}
	m.Tab.Set(tab)
}

func (m *Model) SetPeriod(p string) {
	if p != "today" && p != "week" {
		return
	}
	m.Period.Set(p)
}

func (m *Model) EngineName(id string) string {
	for _, e := range m.Engines.Peek() {
		if e.ID == id {
			if e.Name != "" {
				return e.Name
			}
			return e.ID
		}
	}
	return id
}

func (m *Model) OpenSession(id string) {
	m.app.Select(id)
}
