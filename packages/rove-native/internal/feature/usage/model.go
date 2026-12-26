package usage

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	receiptDays  = 14
	receiptTurns = 500
	scanPollMS   = 3000
	pollTicks    = 10
	idleTicks    = 20
)

type ScanProgress struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}

type QuotaWindow struct {
	Kind     string   `json:"kind"`
	Label    string   `json:"label"`
	Percent  float64  `json:"percent"`
	ResetsAt *float64 `json:"resetsAt"`
}

type QuotaAccount struct {
	ID         string        `json:"id"`
	Label      string        `json:"label"`
	Source     string        `json:"source"`
	Also       []string      `json:"also"`
	Plan       string        `json:"plan"`
	Active     bool          `json:"active"`
	Stale      bool          `json:"stale"`
	Error      string        `json:"error"`
	Windows    []QuotaWindow `json:"windows"`
	CapturedAt float64       `json:"capturedAt"`
}

type QuotaUsage struct {
	Vendor     string         `json:"vendor"`
	Name       string         `json:"name"`
	Windows    []QuotaWindow  `json:"windows"`
	CapturedAt float64        `json:"capturedAt"`
	Accounts   []QuotaAccount `json:"accounts"`
	Via        string         `json:"via"`
}

type UsageReply struct {
	Usage []QuotaUsage `json:"usage"`
}

type TurnTally struct {
	InputTokens  float64 `json:"input_tokens"`
	OutputTokens float64 `json:"output_tokens"`
}

type TurnRecord struct {
	Vendor    string     `json:"vendor"`
	Model     string     `json:"model"`
	StartedAt float64    `json:"startedAt"`
	EndedAt   float64    `json:"endedAt"`
	Usage     *TurnTally `json:"usage"`
	Usd       *float64   `json:"usd"`
}

type TurnsReply struct {
	Turns   []TurnRecord `json:"turns"`
	Readers []string     `json:"readers"`
}

type CostPerMerged struct {
	Tau *float64 `json:"tau"`
	Usd *float64 `json:"usd"`
}

type Outcomes struct {
	Merged        int           `json:"merged"`
	Closed        int           `json:"closed"`
	Abandoned     int           `json:"abandoned"`
	CostPerMerged CostPerMerged `json:"costPerMerged"`
	Unpriced      int           `json:"unpriced"`
}

type DigestReply struct {
	Outcomes *Outcomes `json:"outcomes"`
}

type Use struct {
	Tokens         float64 `json:"tokens"`
	Output         float64 `json:"output"`
	Weighted       float64 `json:"weighted"`
	Cost           float64 `json:"cost"`
	UnpricedTokens float64 `json:"unpricedTokens"`
}

type ChildUse struct {
	TaskID string `json:"taskId"`
	Own    Use    `json:"own"`
}

type SessionUse struct {
	TaskID   string     `json:"taskId"`
	Own      Use        `json:"own"`
	Total    Use        `json:"total"`
	Children []ChildUse `json:"children"`
}

type EngineUse struct {
	Engine   string       `json:"engine"`
	Total    Use          `json:"total"`
	Untied   *Use         `json:"untied"`
	Sessions []SessionUse `json:"sessions"`
}

type SessionPeriods struct {
	Today []EngineUse `json:"today"`
	Week  []EngineUse `json:"week"`
}

type SessionsData struct {
	Sessions *SessionPeriods `json:"sessions"`
	Readers  []string        `json:"readers"`
	Scanning *ScanProgress   `json:"scanning"`
	Failed   bool            `json:"failed"`
}

type LedgerRow struct {
	Day            string  `json:"day"`
	Engine         string  `json:"engine"`
	Model          string  `json:"model"`
	Input          float64 `json:"input"`
	Output         float64 `json:"output"`
	CacheRead      float64 `json:"cacheRead"`
	CacheWrite     float64 `json:"cacheWrite"`
	Entries        float64 `json:"entries"`
	Cost           float64 `json:"cost"`
	UnpricedTokens float64 `json:"unpricedTokens"`
}

type LedgerSnapshot struct {
	Since     string      `json:"since"`
	Through   string      `json:"through"`
	ScannedAt float64     `json:"scannedAt"`
	Files     float64     `json:"files"`
	Rows      []LedgerRow `json:"rows"`
}

type RoveStats struct {
	Sessions  float64  `json:"sessions"`
	Turns     float64  `json:"turns"`
	TurnMs    float64  `json:"turnMs"`
	Since     *float64 `json:"since"`
	LinkedPrs float64  `json:"linkedPrs"`
}

type PriceSource struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type Prices struct {
	AsOf    string        `json:"asOf"`
	Sources []PriceSource `json:"sources"`
}

type StatsReply struct {
	Rove       *RoveStats      `json:"rove"`
	Tokens     *LedgerSnapshot `json:"tokens"`
	Scanning   *ScanProgress   `json:"scanning"`
	Error      *string         `json:"error"`
	WindowDays int             `json:"windowDays"`
	TurnLimit  int             `json:"turnLimit"`
	Prices     Prices          `json:"prices"`
}

type EngineRow struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type EngineList struct {
	Engines []EngineRow `json:"engines"`
}

type ReceiptSum struct {
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
}

type ReceiptDay struct {
	Day      string
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
	ByEngine map[string]float64
	Partial  bool
}

type ReceiptCutoff struct {
	Count int
	Day   string
}

type ReceiptModel struct {
	Engine   string
	Model    string
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
}

type ReceiptData struct {
	Days    []ReceiptDay
	Models  []ReceiptModel
	Cutoff  *ReceiptCutoff
	Readers []string
}

type Model struct {
	app      *state.App
	ctx      *ui.Context
	mu       sync.Mutex
	request  func(context.Context, string, any, any) error
	post     func(func())
	loading  map[string]bool
	stopPoll func()
	sessScan bool
	statScan bool
	prefGen  int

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
		request:        app.Client.Request,
		post:           app.Post,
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
		go func() {
			if app.Page.Peek() == "usage" {
				m.ReloadAll()
			}
		}()
	})
	return m
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var apiErr *bridge.APIError
	if errors.As(err, &apiErr) {
		if apiErr.Message != "" {
			if apiErr.Code != "" {
				return apiErr.Code + ": " + apiErr.Message
			}
			return apiErr.Message
		}
		if apiErr.Code != "" {
			return apiErr.Code
		}
	}
	return err.Error()
}

func errorCode(err error) string {
	var apiErr *bridge.APIError
	if errors.As(err, &apiErr) {
		return apiErr.Code
	}
	return ""
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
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
			m.loadSessions()
			m.loadStats()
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

func (m *Model) loadPrefs() {
	if !m.begin("prefs") {
		return
	}
	m.mu.Lock()
	gen := m.prefGen
	m.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var raw bridge.PrefsReply
		err := m.do(ctx, "prefs.get", nil, &raw)
		m.end("prefs")
		if err != nil {
			return
		}
		show := raw.String("usageShow")
		if show != "left" {
			show = "used"
		}
		masked := false
		if b, ok := raw.Prefs["usageMaskNames"]; ok {
			_ = json.Unmarshal(b, &masked)
		}
		m.post(func() {
			m.mu.Lock()
			edited := m.prefGen != gen || m.loading["pref:usageShow"] || m.loading["pref:usageMaskNames"]
			m.mu.Unlock()
			if edited {
				return
			}
			m.Show.Set(show)
			m.Masked.Set(masked)
		})
	}()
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "prefs.set", map[string]any{"key": key, "value": value}, nil)
		m.mu.Lock()
		delete(m.loading, "pref:"+key)
		m.mu.Unlock()
		if err != nil {
			m.post(func() {
				revert()
				m.toast("error", fill("usage.prefFailed", "error", errorText(err)))
			})
		}
	}()
}

func (m *Model) toast(kind, text string) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Type: kind, Title: text, Timeout: 6 * time.Second})
	}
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

func (m *Model) loadReceipt() {
	if !m.begin("receipt") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply TurnsReply
		err := m.do(ctx, "turns.list", map[string]any{"sinceDays": receiptDays, "limit": receiptTurns}, &reply)
		m.end("receipt")
		m.post(func() {
			if err != nil {
				m.ReceiptErr.Set(errorText(err))
				m.ReceiptStale.Set(m.ReceiptLoaded.Peek())
				m.ReceiptLoaded.Set(true)
				return
			}
			m.ReceiptErr.Set("")
			m.ReceiptStale.Set(false)
			m.Receipt.Set(buildReceipt(reply, time.Now(), receiptDays, receiptTurns))
			m.ReceiptLoaded.Set(true)
		})
	}()
}

func (m *Model) loadQuota() {
	if !m.begin("quota") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply UsageReply
		err := m.do(ctx, "usage.get", map[string]any{}, &reply)
		m.end("quota")
		m.post(func() {
			if err != nil {
				m.QuotaErr.Set(errorText(err))
				m.QuotaStale.Set(m.QuotaLoaded.Peek())
				m.QuotaLoaded.Set(true)
				return
			}
			m.QuotaErr.Set("")
			m.QuotaStale.Set(false)
			m.Quota.Set(reply.Usage)
			m.QuotaLoaded.Set(true)
		})
	}()
}

func (m *Model) loadEngines() {
	if !m.begin("engines") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply EngineList
		err := m.do(ctx, "engines.list", map[string]any{"all": true}, &reply)
		m.end("engines")
		if err != nil {
			return
		}
		m.post(func() { m.Engines.Set(reply.Engines) })
	}()
}

func (m *Model) loadOutcomes() {
	if !m.begin("outcomes") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply DigestReply
		err := m.do(ctx, "repo.digest", map[string]any{"sinceDays": receiptDays}, &reply)
		m.end("outcomes")
		m.post(func() {
			if err != nil {
				m.OutcomesErr.Set(errorText(err))
				m.OutcomesStale.Set(m.OutcomesLoaded.Peek())
				m.OutcomesLoaded.Set(true)
				return
			}
			m.OutcomesErr.Set("")
			m.OutcomesStale.Set(false)
			m.Outcomes.Set(reply.Outcomes)
			m.OutcomesLoaded.Set(true)
		})
	}()
}

func (m *Model) loadSessions() {
	if !m.begin("sessions") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply SessionsData
		err := m.do(ctx, "usage.sessions", map[string]any{}, &reply)
		m.end("sessions")
		m.post(func() {
			if err != nil {
				if errorCode(err) == "UNKNOWN_OP" {
					m.SessionsOld.Set(true)
					m.SessionsErr.Set("")
				} else {
					m.SessionsErr.Set(errorText(err))
					m.SessionsStale.Set(m.SessionsLoaded.Peek())
				}
				m.SessionsLoaded.Set(true)
				return
			}
			m.SessionsOld.Set(false)
			m.SessionsErr.Set("")
			m.SessionsStale.Set(false)
			m.Sessions.Set(&reply)
			m.SessionsLoaded.Set(true)
			m.setScanRun(&m.sessScan, reply.Scanning != nil)
		})
	}()
}

func (m *Model) loadStats() {
	if !m.begin("stats") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		var reply StatsReply
		err := m.do(ctx, "usage.stats", map[string]any{}, &reply)
		m.end("stats")
		m.post(func() {
			if err != nil {
				if errorCode(err) == "LOCAL_ONLY" {
					m.StatsRefused.Set(true)
					m.StatsErr.Set("")
				} else {
					m.StatsErr.Set(errorText(err))
					m.StatsStale.Set(m.StatsLoaded.Peek())
				}
				m.StatsLoaded.Set(true)
				return
			}
			m.StatsErr.Set("")
			m.StatsStale.Set(false)
			m.Stats.Set(&reply)
			m.StatsLoaded.Set(true)
			m.setScanRun(&m.statScan, reply.Scanning != nil)
		})
	}()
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

func fill(key string, kv ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func fillT(key string, kv ...string) string {
	s := i18n.T(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func localDay(ms float64) string {
	return time.UnixMilli(int64(ms)).In(time.Local).Format("2006-01-02")
}

func dayKeys(now time.Time, count int) []string {
	keys := make([]string, 0, count)
	for i := count - 1; i >= 0; i-- {
		d := now.AddDate(0, 0, -i)
		keys = append(keys, d.In(time.Local).Format("2006-01-02"))
	}
	return keys
}

func tokensOf(t TurnRecord) float64 {
	if t.Usage == nil {
		return 0
	}
	return t.Usage.InputTokens + t.Usage.OutputTokens
}

func msOf(t TurnRecord) float64 {
	d := t.EndedAt - t.StartedAt
	if d < 0 {
		return 0
	}
	return d
}

func addTurn(sum *ReceiptSum, t TurnRecord) {
	sum.Turns++
	sum.Tokens += tokensOf(t)
	sum.Ms += msOf(t)
	if t.Usd == nil {
		sum.Unpriced++
	} else {
		sum.Usd += *t.Usd
	}
}

func buildReceipt(reply TurnsReply, now time.Time, count, limit int) ReceiptData {
	keys := dayKeys(now, count)
	index := make(map[string]int, len(keys))
	days := make([]ReceiptDay, len(keys))
	for i, k := range keys {
		index[k] = i
		days[i] = ReceiptDay{Day: k, ByEngine: map[string]float64{}}
	}
	oldest := 0.0
	haveOld := false
	for _, turn := range reply.Turns {
		if !haveOld || turn.StartedAt < oldest {
			oldest = turn.StartedAt
			haveOld = true
		}
		at, ok := index[localDay(turn.StartedAt)]
		if !ok {
			continue
		}
		d := &days[at]
		var sum ReceiptSum
		sum.Turns, sum.Tokens, sum.Ms, sum.Usd, sum.Unpriced = d.Turns, d.Tokens, d.Ms, d.Usd, d.Unpriced
		addTurn(&sum, turn)
		d.Turns, d.Tokens, d.Ms, d.Usd, d.Unpriced = sum.Turns, sum.Tokens, sum.Ms, sum.Usd, sum.Unpriced
		engine := turn.Vendor
		if engine == "" {
			engine = "unknown"
		}
		d.ByEngine[engine] += tokensOf(turn)
	}
	var cutoff *ReceiptCutoff
	if len(reply.Turns) >= limit && haveOld {
		day := localDay(oldest)
		cutoff = &ReceiptCutoff{Count: len(reply.Turns), Day: day}
		for i := range days {
			if cutoff != nil && days[i].Day <= day {
				days[i].Partial = true
			}
		}
	}
	shown := make(map[string]bool, len(keys))
	for _, k := range keys {
		shown[k] = true
	}
	type modelKey struct{ engine, model string }
	models := map[modelKey]*ReceiptModel{}
	for _, turn := range reply.Turns {
		if !shown[localDay(turn.StartedAt)] {
			continue
		}
		if turn.Model == "<synthetic>" && tokensOf(turn) == 0 {
			continue
		}
		engine := turn.Vendor
		if engine == "" {
			engine = "unknown"
		}
		model := normalizeModel(engine, turn.Model)
		var sum ReceiptSum
		addTurn(&sum, turn)
		k := modelKey{engine: engine, model: model}
		row := models[k]
		if row == nil {
			row = &ReceiptModel{Engine: engine, Model: model}
			models[k] = row
		}
		row.Turns += sum.Turns
		row.Tokens += sum.Tokens
		row.Ms += sum.Ms
		row.Usd += sum.Usd
		row.Unpriced += sum.Unpriced
	}
	list := make([]ReceiptModel, 0, len(models))
	for _, row := range models {
		list = append(list, *row)
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Tokens != list[j].Tokens {
			return list[i].Tokens > list[j].Tokens
		}
		return list[i].Turns > list[j].Turns
	})
	return ReceiptData{Days: days, Models: list, Cutoff: cutoff, Readers: reply.Readers}
}

func normalizeModel(engine, model string) string {
	trimmed := strings.TrimSpace(model)
	if trimmed == "" || trimmed == "<synthetic>" {
		return "unknown"
	}
	lower := strings.ToLower(trimmed)
	prefix := strings.ToLower(engine) + "/"
	if engine != "unknown" && strings.HasPrefix(lower, prefix) {
		if rest := strings.TrimSpace(trimmed[len(prefix):]); rest != "" {
			trimmed = rest
		}
	}
	trimmed = withoutPath(trimmed)
	return trimmed
}

func withoutPath(model string) string {
	if model == "" {
		return model
	}
	first := model[0]
	if first != '~' && !strings.ContainsAny(model, `/\:`) {
		return model
	}
	if first != '~' && !strings.Contains(model, "/") && !strings.Contains(model, `\`) && !strings.Contains(model, ":") {
		return model
	}
	parts := strings.FieldsFunc(model, func(r rune) bool { return r == '/' || r == '\\' })
	if len(parts) == 0 {
		return model
	}
	return parts[len(parts)-1]
}
