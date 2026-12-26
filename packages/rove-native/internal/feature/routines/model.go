package routines

import (
	"context"
	"encoding/json"
	"fmt"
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

type EventFilter struct {
	Branch string `json:"branch,omitempty"`
	Event  string `json:"event,omitempty"`
	Action string `json:"action,omitempty"`
}

type EventTrigger struct {
	Kind   string       `json:"kind"`
	Filter *EventFilter `json:"filter,omitempty"`
}

type Precheck struct {
	Command string `json:"command"`
}

type Script struct {
	Command string `json:"command"`
}

type Target struct {
	Kind   string `json:"kind"`
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
}

type Webhook struct {
	Secret string `json:"secret"`
}

type Automation struct {
	ID                string         `json:"id"`
	Name              string         `json:"name"`
	Repo              string         `json:"repo,omitempty"`
	WorkDir           string         `json:"workDir,omitempty"`
	Prompt            string         `json:"prompt"`
	Vendor            string         `json:"vendor,omitempty"`
	Model             string         `json:"model,omitempty"`
	ModelEffort       string         `json:"modelEffort,omitempty"`
	Schedule          string         `json:"schedule,omitempty"`
	EventTriggers     []EventTrigger `json:"eventTriggers,omitempty"`
	Precheck          *Precheck      `json:"precheck,omitempty"`
	Script            *Script        `json:"script,omitempty"`
	PersistentSession bool           `json:"persistentSession,omitempty"`
	NewConversation   bool           `json:"newConversation,omitempty"`
	Target            *Target        `json:"target,omitempty"`
	Webhook           *Webhook       `json:"webhook,omitempty"`
	EngineFallback    string         `json:"engineFallback,omitempty"`
	Enabled           bool           `json:"enabled"`
	NextRunAt         string         `json:"nextRunAt,omitempty"`
	LastOccurrenceAt  string         `json:"lastOccurrenceAt,omitempty"`
	CreatedAt         string         `json:"createdAt"`
	UpdatedAt         string         `json:"updatedAt"`
}

func (a Automation) HasEvent() bool {
	if len(a.EventTriggers) > 0 {
		return true
	}
	if a.Webhook != nil && a.Webhook.Secret != "" {
		return true
	}
	return false
}

func (a Automation) TriggerMode() string {
	sched, ev := a.Schedule != "", a.HasEvent()
	switch {
	case sched && ev:
		return "hybrid"
	case ev:
		return "event"
	}
	return "schedule"
}

func (a Automation) EventsText() string {
	if len(a.EventTriggers) == 0 {
		if a.HasEvent() {
			return "webhook"
		}
		return ""
	}
	parts := make([]string, 0, len(a.EventTriggers))
	for _, tr := range a.EventTriggers {
		parts = append(parts, formatEventTrigger(tr))
	}
	return strings.Join(parts, ", ")
}

func (a Automation) WebhookPath() string {
	return "/hooks/routines/" + a.ID
}

func formatEventTrigger(tr EventTrigger) string {
	f := tr.Filter
	if f == nil {
		return tr.Kind
	}
	var parts []string
	if f.Event != "" {
		if f.Action != "" {
			parts = append(parts, f.Event+"."+f.Action)
		} else {
			parts = append(parts, f.Event)
		}
	} else if f.Action != "" {
		parts = append(parts, f.Action)
	}
	if f.Branch != "" {
		parts = append(parts, f.Branch)
	}
	if len(parts) == 0 {
		return tr.Kind
	}
	return tr.Kind + " (" + strings.Join(parts, ", ") + ")"
}

type LastFailure struct {
	At     string `json:"at"`
	Reason string `json:"reason"`
}

type RoutinesReply struct {
	DefaultTaskVendor string                 `json:"defaultTaskVendor"`
	DirectoryVendor   string                 `json:"directoryVendor"`
	EngineFallback    string                 `json:"engineFallback"`
	Automations       []Automation           `json:"automations"`
	KeepsDaemonAlive  bool                   `json:"keepsDaemonAlive"`
	LastRunStatus     map[string]string      `json:"lastRunStatus"`
	LastFailure       map[string]LastFailure `json:"lastFailure"`
}

type RunResponse struct {
	Text string `json:"text"`
	At   string `json:"at"`
}

type PrecheckResult struct {
	ExitCode   *int    `json:"exitCode"`
	TimedOut   bool    `json:"timedOut"`
	Stdout     string  `json:"stdout"`
	Stderr     string  `json:"stderr"`
	DurationMs float64 `json:"durationMs"`
}

type SkipVerdict struct {
	Reason string `json:"reason"`
}

type Run struct {
	ID             string          `json:"id"`
	AutomationID   string          `json:"automationId"`
	EngineModel    string          `json:"engineModel"`
	EngineSwitch   string          `json:"engineSwitch"`
	Engine         string          `json:"engine"`
	RunNumber      int             `json:"runNumber"`
	ScheduledFor   string          `json:"scheduledFor"`
	Status         string          `json:"status"`
	Trigger        string          `json:"trigger"`
	Event          string          `json:"event"`
	TaskID         string          `json:"taskId"`
	TabID          string          `json:"tabId"`
	PrecheckResult *PrecheckResult `json:"precheckResult"`
	Blocked        *SkipVerdict    `json:"blocked"`
	Error          string          `json:"error"`
	At             string          `json:"at"`
	DeliveryStatus string          `json:"deliveryStatus"`
	Response       *RunResponse    `json:"response"`
}

type RunsReply struct {
	Runs []Run `json:"runs"`
}

type PreviewReply struct {
	Runs     []string `json:"runs"`
	TimeZone string   `json:"timeZone"`
	Computer string   `json:"computer"`
}

type EngineModel struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type Engine struct {
	ID           string        `json:"id"`
	Name         string        `json:"name"`
	Models       []EngineModel `json:"models"`
	EffortLevels []string      `json:"effortLevels"`
}

type Model struct {
	app     *state.App
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())
	noFetch bool
	ctx     *ui.Context

	listBusy   bool
	pollGen    int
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

func (m *Model) toastNow(kind, msg string) {
	if m.ctx == nil || msg == "" {
		return
	}
	m.ctx.AddToast(ui.Toast{Type: kind, Title: msg, Timeout: 5 * time.Second})
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var apiErr *bridge.APIError
	if ok := asAPIError(err, &apiErr); ok && apiErr != nil {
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

func asAPIError(err error, target **bridge.APIError) bool {
	if err == nil {
		return false
	}
	if e, ok := err.(*bridge.APIError); ok {
		*target = e
		return true
	}
	return false
}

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
				m.LoadErr.Set(errorText(err))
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
				m.RunsErr.Set(errorText(err))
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
			}
		})
	}()
}

func (m *Model) taskRepos() []string {
	var out []string
	for _, t := range m.app.Tasks.Peek() {
		if t.Repo != "" {
			out = append(out, t.Repo)
		}
	}
	return out
}

func mergeRepos(saved, fromTasks []string) []string {
	seen := map[string]bool{}
	var out []string
	for _, r := range append(append([]string(nil), saved...), fromTasks...) {
		r = strings.TrimSpace(r)
		if r == "" || seen[r] {
			continue
		}
		seen[r] = true
		out = append(out, r)
	}
	sort.Strings(out)
	return out
}

func (m *Model) StartPoll() {
	m.mu.Lock()
	m.pollGen++
	gen := m.pollGen
	m.mu.Unlock()
	go m.poll(gen, 5*time.Second)
}

func (m *Model) poll(gen int, d time.Duration) {
	time.Sleep(d)
	m.mu.Lock()
	same := m.pollGen == gen
	m.mu.Unlock()
	if !same || m.app.Page.Peek() != "routines" {
		return
	}
	m.post(func() {
		m.Refresh()
		if id := m.Selected.Peek(); id != "" {
			m.RefreshRuns(id)
		}
	})
	m.poll(gen, 5*time.Second)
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

func RoutineNeedsYou(reply RoutinesReply, id string) bool {
	status := reply.LastRunStatus[id]
	return status == "dispatch_failed" || status == "skipped_unavailable" || status == "script_failed"
}

func RoutineLook(status string, enabled bool) string {
	if status == "dispatch_failed" || status == "script_failed" {
		return "error"
	}
	if status == "skipped_unavailable" {
		return "waiting"
	}
	if !enabled || status == "" || strings.HasPrefix(status, "skipped_") {
		return "idle"
	}
	return "done"
}

func MatchesFilter(a Automation, filter int) bool {
	switch filter {
	case 1:
		mode := a.TriggerMode()
		return mode == "schedule" || mode == "hybrid"
	case 2:
		mode := a.TriggerMode()
		return mode == "event" || mode == "hybrid"
	}
	return true
}

type Section struct {
	Key  string
	Rows []Automation
}

func Sections(reply RoutinesReply, filter int) []Section {
	var need, active, paused []Automation
	for _, a := range reply.Automations {
		if !MatchesFilter(a, filter) {
			continue
		}
		switch {
		case RoutineNeedsYou(reply, a.ID):
			need = append(need, a)
		case a.Enabled:
			active = append(active, a)
		default:
			paused = append(paused, a)
		}
	}
	return []Section{
		{Key: "routines.needYou", Rows: need},
		{Key: "routines.active", Rows: active},
		{Key: "routines.paused", Rows: paused},
	}
}

func VisibleRows(reply RoutinesReply, filter int) []Automation {
	var out []Automation
	for _, s := range Sections(reply, filter) {
		out = append(out, s.Rows...)
	}
	return out
}

type engineChoice struct {
	vendor string
	model  string
}

func (m *Model) choicesFor(a Automation) []engineChoice {
	var backups []engineChoice
	for _, item := range strings.Split(a.EngineFallback, ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		parts := strings.SplitN(item, ":", 2)
		vendor := strings.TrimSpace(parts[0])
		model := ""
		if len(parts) > 1 {
			model = strings.TrimSpace(parts[1])
		}
		if vendor == "" {
			continue
		}
		backups = append(backups, engineChoice{vendor: vendor, model: model})
	}
	primaryVendor := a.Vendor
	primaryModel := a.Model
	if primaryVendor == "" && len(backups) > 0 {
		primaryVendor = backups[0].vendor
		primaryModel = backups[0].model
		backups = backups[1:]
	}
	if primaryVendor == "" {
		primaryVendor = m.defaultVendorFor(a)
	}
	if primaryVendor == "" {
		if es := m.Engines.Peek(); len(es) > 0 {
			primaryVendor = es[0].ID
		}
	}
	if primaryVendor == "" {
		return backups
	}
	out := []engineChoice{{vendor: primaryVendor, model: primaryModel}}
	for _, b := range backups {
		if b.vendor == primaryVendor {
			continue
		}
		out = append(out, b)
	}
	return out
}

func encodeEngineFallback(choices []engineChoice) string {
	if len(choices) <= 1 {
		return ""
	}
	parts := make([]string, 0, len(choices)-1)
	for _, c := range choices[1:] {
		if c.model != "" {
			parts = append(parts, c.vendor+":"+c.model)
		} else {
			parts = append(parts, c.vendor)
		}
	}
	return strings.Join(parts, ",")
}

func OutcomeOf(run Run) string {
	switch run.Status {
	case "dispatched", "revived", "ran":
		return "ok"
	case "skipped_blocked":
		return "blocked"
	case "dispatch_failed", "skipped_unavailable", "script_failed":
		return "failed"
	}
	return "skipped"
}

func FilterRuns(runs []Run, outcome string) []Run {
	out := make([]Run, 0, len(runs))
	for _, r := range runs {
		if outcome == "" || OutcomeOf(r) == outcome {
			out = append(out, r)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		ti := parseISO(out[i].At)
		tj := parseISO(out[j].At)
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return out[i].RunNumber > out[j].RunNumber
	})
	return out
}

type RunGroup struct {
	Runs []Run
}

func GroupRuns(runs []Run) []RunGroup {
	var groups []RunGroup
	for _, r := range runs {
		var last *Run
		if len(groups) > 0 && len(groups[len(groups)-1].Runs) > 0 {
			g := &groups[len(groups)-1]
			last = &g.Runs[len(g.Runs)-1]
		}
		same := last != nil && last.TaskID == "" && r.TaskID == "" &&
			respText(*last) == respText(r) &&
			last.Engine == r.Engine && last.EngineModel == r.EngineModel && last.EngineSwitch == r.EngineSwitch &&
			last.Status == r.Status && last.Trigger == r.Trigger && last.Error == r.Error &&
			blockedReason(*last) == blockedReason(r)
		if same {
			groups[len(groups)-1].Runs = append(groups[len(groups)-1].Runs, r)
		} else {
			groups = append(groups, RunGroup{Runs: []Run{r}})
		}
	}
	return groups
}

func respText(r Run) string {
	if r.Response == nil {
		return ""
	}
	return r.Response.Text
}

func blockedReason(r Run) string {
	if r.Blocked == nil {
		return ""
	}
	return r.Blocked.Reason
}

func parseISO(s string) time.Time {
	if s == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t
	}
	return time.Time{}
}

func whenText(now time.Time, iso string) string {
	t := parseISO(iso)
	if t.IsZero() {
		return "—"
	}
	delta := t.Sub(now)
	ahead := delta >= 0
	abs := delta
	if abs < 0 {
		abs = -abs
	}
	minutes := int(abs.Minutes())
	hours := minutes / 60
	switch {
	case minutes < 1:
		if ahead {
			return i18n.Peek("routines.when.now")
		}
		return i18n.Peek("routines.when.justNow")
	case minutes < 60:
		key := "routines.when.minutesAgo"
		if ahead {
			key = "routines.when.inMinutes"
		}
		return fill(key, "n", fmt.Sprint(minutes))
	case hours < 24:
		key := "routines.when.hoursAgo"
		if ahead {
			key = "routines.when.inHours"
		}
		return fill(key, "n", fmt.Sprint(hours))
	}
	return dayLabel(t, now)
}

func localeEn() bool {
	return i18n.Peek("routines.locale") == "en"
}

func weekdayShort(t time.Time) string {
	if localeEn() {
		return t.Format("Mon")
	}
	return [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[t.Weekday()]
}

func localizedDay(t time.Time, year bool) string {
	if localeEn() {
		if year {
			return t.Format("Jan 2, 2006")
		}
		return t.Format("Jan 2")
	}
	if year {
		return fmt.Sprintf("%d年%d月%d日", t.Year(), int(t.Month()), t.Day())
	}
	return fmt.Sprintf("%d月%d日", int(t.Month()), t.Day())
}

func weekdayDayClock(t time.Time, year bool) string {
	clock := t.Format("15:04")
	if localeEn() {
		if year {
			return fmt.Sprintf("%s, %s, %s", t.Format("Mon"), t.Format("Jan 2, 2006"), clock)
		}
		return fmt.Sprintf("%s, %s, %s", t.Format("Mon"), t.Format("Jan 2"), clock)
	}
	return fmt.Sprintf("%s%s %s", localizedDay(t, year), weekdayShort(t), clock)
}

func needsYear(at, now time.Time) bool {
	return at.Sub(now) >= 180*24*time.Hour
}

func capitalize(text string) string {
	r := []rune(text)
	if len(r) == 0 {
		return text
	}
	if r[0] >= 'a' && r[0] <= 'z' {
		r[0] = r[0] - 'a' + 'A'
	}
	return string(r)
}

func dayLabel(t, now time.Time) string {
	lt, ln := t.In(time.Local), now.In(time.Local)
	return localizedDay(lt, lt.Year() != ln.Year())
}

func nextRunText(iso string, now time.Time, zone PreviewReply) string {
	t := parseISO(iso)
	if t.IsZero() {
		return "—"
	}
	loc := time.Local
	if zone.TimeZone != "" {
		if z, err := time.LoadLocation(zone.TimeZone); err == nil {
			loc = z
		}
	}
	parts := []string{}
	if t.Sub(now) < 24*time.Hour {
		parts = append(parts, capitalize(whenText(now, iso)))
	}
	lt := t.In(loc)
	parts = append(parts, weekdayDayClock(lt, needsYear(t, now)))
	if zone.TimeZone != "" && zone.TimeZone != time.Local.String() {
		parts = append(parts, fill("routines.zone", "computer", zone.Computer, "zone", zone.TimeZone))
	}
	return strings.Join(parts, " · ")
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

func repoLabel(m *Model, repo string) string {
	if repo == "" {
		return i18n.Peek("routines.noProject")
	}
	parts := strings.Split(strings.TrimRight(repo, "/"), "/")
	if len(parts) > 0 && parts[len(parts)-1] != "" {
		return parts[len(parts)-1]
	}
	return repo
}

func routineEngineText(a Automation, nameOf func(string) string, unset string) (full, short string, ok bool) {
	if a.Script != nil || a.Target != nil {
		return "", "", false
	}
	name := unset
	if a.Vendor != "" {
		name = nameOf(a.Vendor)
	}
	parts := []string{name}
	if a.Model != "" {
		parts = append(parts, a.Model)
	}
	if a.ModelEffort != "" {
		parts = append(parts, a.ModelEffort)
	}
	short = name
	if a.Model != "" {
		short = a.Model
	}
	return strings.Join(parts, " · "), short, true
}

func runErrorText(err string) (summary, full string) {
	if err == "" {
		return "", ""
	}
	start := strings.Index(err, "{")
	end := strings.LastIndex(err, "}")
	if start < 0 || end <= start {
		return err, err
	}
	var value any
	if json.Unmarshal([]byte(err[start:end+1]), &value) != nil {
		return err, err
	}
	prefix := strings.TrimSpace(err[:start])
	inner := value
	if obj, ok := value.(map[string]any); ok {
		if e, ok := obj["error"]; ok {
			inner = e
		}
	}
	said := ""
	if obj, ok := inner.(map[string]any); ok {
		msg, _ := obj["message"].(string)
		code, _ := obj["code"].(string)
		if msg != "" {
			if code != "" {
				said = code + ": " + msg
			} else {
				said = msg
			}
		}
	}
	prefix = strings.TrimSuffix(prefix, ":")
	if said != "" {
		if prefix != "" {
			return prefix + " — " + said, prefix + "\n" + err[start:end+1]
		}
		return said, err
	}
	return err, err
}

func responseDisplay(text string) string {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return text
	}
	if trimmed[0] != '[' && trimmed[0] != '{' {
		return text
	}
	var v any
	if json.Unmarshal([]byte(trimmed), &v) != nil {
		return text
	}
	pretty, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return text
	}
	return string(pretty)
}

func (m *Model) taskLabel(id string) string {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			if t.Label != "" {
				return t.Label
			}
			return t.Title
		}
	}
	return id
}

func (m *Model) deliversText(a Automation) string {
	if a.Target != nil {
		return fill("routines.targetExisting", "task", m.taskLabel(a.Target.TaskID), "tab", a.Target.TabID)
	}
	if a.PersistentSession {
		if a.NewConversation {
			return i18n.Peek("routines.targetStandingNew")
		}
		return i18n.Peek("routines.targetStanding")
	}
	return i18n.Peek("routines.targetFresh")
}

func (m *Model) engineName(id string) string {
	for _, e := range m.Engines.Peek() {
		if e.ID == id && e.Name != "" {
			return e.Name
		}
	}
	return id
}
