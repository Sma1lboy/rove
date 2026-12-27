package state

import (
	"context"
	"encoding/json"
	"log"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/modshared"
	"rove-native/internal/theme"
)

type ConnStatus int

const (
	Connecting ConnStatus = iota
	Open
	Retrying
	SignedOut
)

type Conn struct {
	Status   ConnStatus
	Failures int
	Hello    *bridge.Hello
}

type Prefs struct {
	Locale              string
	ThemeMode           string
	ThemeLight          string
	ThemeDark           string
	FocusAccent         string
	UIFontSize          float64
	WorkingBorder       string
	KeyHints            bool
	RailFoldShowsActive bool
	MonoFont            string
	UIFont              string
	TermFontSize        float64
	TermFontWeight      int
	TermLineHeight      float64
	TermLetterSpacing   float64
	TabStrip            string
	SplitStyle          string
	ScrollbackRows      int
	FontLigatures       bool
	TermCursorStyle     string
	TermCursorBlink     bool
	Toast               bool
	Sound               bool
	SoundVolume         float64
	CrossTask           bool
	FinishedAlerts      bool
	SessionWave         bool
	StatusMark          string
	RailRowHeight       float32
	RunningTitle        string
}

type PromptPush struct {
	PromptID    string `json:"promptId"`
	Title       string `json:"title"`
	Placeholder string `json:"placeholder"`
	Initial     string `json:"initial"`
}

type NewSessionSeed struct {
	Repo       string `json:"repo,omitempty"`
	BaseBranch string `json:"baseBranch,omitempty"`
	Prompt     string `json:"prompt,omitempty"`
	Worktree   *bool  `json:"worktree,omitempty"`
	Machine    string `json:"machine,omitempty"`
	Engine     string `json:"engine,omitempty"`
	Ungrouped  bool   `json:"ungrouped,omitempty"`
	Count      int    `json:"count,omitempty"`
}

func (s NewSessionSeed) Empty() bool {
	return s.Repo == "" && s.BaseBranch == "" && s.Prompt == "" && s.Machine == "" && s.Engine == "" && s.Worktree == nil && !s.Ungrouped && s.Count == 0
}

type bootState struct {
	Selected string `json:"selected,omitempty"`
	Page     string `json:"page,omitempty"`
	Tab      string `json:"tab,omitempty"`
}

var bootFileMu sync.Mutex

var writeBootState = saveBootState

func bootFilePath(dir string) string {
	return filepath.Join(dir, "boot.json")
}

func loadBootState(dir string) bootState {
	if dir == "" {
		return bootState{}
	}
	bootFileMu.Lock()
	defer bootFileMu.Unlock()
	data, err := os.ReadFile(bootFilePath(dir))
	if err != nil {
		return bootState{}
	}
	var st bootState
	if json.Unmarshal(data, &st) != nil {
		return bootState{}
	}
	return st
}

func saveBootState(dir string, st bootState) {
	if dir == "" {
		return
	}
	data, err := json.Marshal(st)
	if err != nil {
		return
	}
	bootFileMu.Lock()
	defer bootFileMu.Unlock()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return
	}
	path := bootFilePath(dir)
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return
	}
	_ = os.Rename(tmp, path)
}

type App struct {
	Client    *bridge.Client
	BridgeURL string
	Locale    string
	StateDir  string

	Conn           *ui.Signal[Conn]
	Tasks          *ui.Signal[[]bridge.TaskRow]
	Payload        *ui.Signal[Payload]
	archivedKey    string
	Attention      *ui.Signal[[]Attention]
	Gates          *ui.Signal[[]bridge.GateRow]
	Tabs           *ui.Signal[map[string][]Tab]
	Selected       *ui.Signal[string]
	Loaded         *ui.Signal[bool]
	Prefs          *ui.Signal[Prefs]
	Palettes       *ui.Signal[theme.Palettes]
	Palette        *ui.Signal[theme.Palette]
	Page           *ui.Signal[string]
	PageArg        *ui.Signal[string]
	NewSessionSeed *ui.Signal[NewSessionSeed]
	Continue       *ui.Signal[Continue]
	Prompt         *ui.Signal[*PromptPush]
	ConnectorFocus *ui.Signal[string]
	ModFocus       *ui.Signal[string]
	ModPanes       *ui.Signal[[]mods.Pane]
	RightPanel     *ui.Signal[string]
	PanelExpanded  *ui.Signal[bool]
	ChatSidebar    *ui.Signal[bool]
	ChatModes      *ui.Signal[[]string]
	SidebarOpen    *ui.Signal[bool]
	PaletteOpen    *ui.Signal[bool]
	PaletteSurface *ui.Signal[string]
	HelpOpen       *ui.Signal[bool]
	InboxBot       *ui.Signal[string]
	Visits         *ui.Signal[[]Visit]
	visitsMu       sync.Mutex
	Mods           *ui.Signal[map[string]bool]
	HoldPlace      func()
	HeaderStrip    func() bool
	ChatTails      *ui.Signal[int]

	mu            sync.Mutex
	post          func(func())
	queue         []func()
	once          sync.Once
	closed        bool
	done          chan struct{}
	resyncGen     int
	retryBackoff  []time.Duration
	request       func(ctx context.Context, op string, args any, out any) error
	blankPage     string
	watching      bool
	hooksMu       sync.Mutex
	payloadHooks  []func(Payload)
	inboxHooks    []func(Payload, map[string][]Tab)
	tabsBusy      bool
	awaitingFirst bool
	knownLive     bool
	autoBlank     bool
	bootTab       string
	bootMu        sync.Mutex
	bootLast      bootState
	bootPending   *bootState
	bootWake      chan struct{}
	bootStop      chan struct{}
	bootDone      chan struct{}
}

func New(cfg bridge.Config, localeOverride string, initialPage ...string) *App {
	pals := theme.DefaultPalettes()
	blankPage := ""
	if len(initialPage) > 0 {
		blankPage = initialPage[0]
	}
	stateDir := strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR"))
	saved := loadBootState(stateDir)
	chatUI := loadChatUI()
	a := &App{
		Client:    bridge.NewClient(cfg),
		BridgeURL: cfg.URL,
		Locale:    localeOverride,
		Conn:      ui.NewSignal(Conn{Status: Connecting}),
		Tasks:     ui.NewSignalFunc([]bridge.TaskRow(nil), slices.Equal),
		Payload:   ui.NewSignalFunc(Payload{}, nil),
		Attention: ui.NewSignalFunc([]Attention(nil), nil),
		Gates:     ui.NewSignalFunc([]bridge.GateRow(nil), func(a, b []bridge.GateRow) bool { return reflect.DeepEqual(a, b) }),
		Tabs:      ui.NewSignalFunc(map[string][]Tab{}, nil),
		Selected:  ui.NewSignal(saved.Selected),
		Loaded:    ui.NewSignal(false),
		ChatTails: ui.NewSignal(0),
		Prefs: ui.NewSignal(Prefs{
			Locale:              "zh",
			ThemeMode:           "auto",
			UIFontSize:          defaultUIFontSize,
			WorkingBorder:       defaultWorkingBorder,
			KeyHints:            defaultKeyHints,
			RailFoldShowsActive: true,
			TermFontSize:        defaultTermFontSize,
			TermFontWeight:      defaultTermFontWeight,
			TermLineHeight:      defaultTermLineHeight,
			TermLetterSpacing:   defaultTermLetterSpacing,
			TabStrip:            defaultTabStrip,
			SplitStyle:          defaultSplitStyle,
			ScrollbackRows:      defaultScrollbackRows,
			FontLigatures:       true,
			TermCursorStyle:     defaultTermCursorStyle,
			TermCursorBlink:     true,
			Toast:               true,
			Sound:               true,
			SoundVolume:         defaultSoundVolume,
			CrossTask:           true,
			FinishedAlerts:      true,
			SessionWave:         true,
			StatusMark:          "both",
			RailRowHeight:       32,
			RunningTitle:        "shimmer",
		}),
		Palettes:       ui.NewSignal(pals),
		Palette:        ui.NewSignal(pals.Dark),
		Page:           ui.NewSignal(saved.Page),
		PageArg:        ui.NewSignal(""),
		NewSessionSeed: ui.NewSignal(NewSessionSeed{}),
		Continue:       ui.NewSignal(Continue{}),
		Prompt:         ui.NewSignal[*PromptPush](nil),
		ConnectorFocus: ui.NewSignal(""),
		ModFocus:       ui.NewSignal(""),
		ModPanes:       ui.NewSignalFunc([]mods.Pane(nil), nil),
		RightPanel:     ui.NewSignal(""),
		PanelExpanded:  ui.NewSignal(false),
		ChatSidebar:    ui.NewSignal(chatUI.ChatSidebar),
		ChatModes:      ui.NewSignalFunc(chatUI.ChatModes, slices.Equal),
		SidebarOpen:    ui.NewSignal(true),
		PaletteOpen:    ui.NewSignal(false),
		PaletteSurface: ui.NewSignal(""),
		HelpOpen:       ui.NewSignal(false),
		InboxBot:       ui.NewSignal(""),
		Visits:         ui.NewSignalFunc(loadVisits(stateDir), slices.Equal),
		Mods:           ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		done:           make(chan struct{}),
		retryBackoff:   []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second},
		StateDir:       stateDir,
		blankPage:      blankPage,
		awaitingFirst:  true,
		bootTab:        saved.Tab,
		bootLast:       saved,
		bootWake:       make(chan struct{}, 1),
	}
	if stateDir != "" {
		a.bootStop = make(chan struct{})
		a.bootDone = make(chan struct{})
		go a.runBootWriter()
	}
	a.request = a.Client.Request
	// The language of the last run, or the system's, until the settings arrive.
	loc := i18n.Normalize(mygo.App.Locale())
	if localeOverride != "" {
		loc = i18n.Normalize(localeOverride)
		a.Locale = loc
	}
	i18n.Set(loc)
	firstStatus := true
	a.Client.OnStatus(func(s bridge.Status) {
		if firstStatus {
			firstStatus = false
			if s.State == bridge.StateConnecting && s.Failures == 0 && s.Hello == nil {
				return
			}
		}
		a.Post(func() {
			a.Conn.Set(Conn{Status: ConnStatus(s.State), Failures: s.Failures, Hello: s.Hello})
		})
	})
	a.Client.OnOpen(func() {
		a.beginSync()
		go a.resync()
	})
	a.Client.On("tasks", func(raw json.RawMessage) {
		var payload Payload
		if json.Unmarshal(raw, &payload) != nil {
			return
		}
		a.Post(func() { a.applyPayload(payload) })
	})
	a.Client.On("tabs", func(raw json.RawMessage) {
		var ev struct {
			TaskIDs []string `json:"taskIds"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		a.Post(func() {
			next := make(map[string][]Tab, len(a.Tabs.Peek()))
			for id, list := range a.Tabs.Peek() {
				next[id] = list
			}
			for _, id := range ev.TaskIDs {
				delete(next, id)
			}
			a.Tabs.Set(next)
			a.notifyInboxHooks(a.Payload.Peek(), next)
			go a.fetchTabs(a.Payload.Peek())
		})
	})
	a.Client.On("prompt", func(raw json.RawMessage) {
		var push PromptPush
		if json.Unmarshal(raw, &push) != nil || push.PromptID == "" || push.Title == "" {
			return
		}
		a.Post(func() {
			if a.Prompt.Peek() == nil {
				a.Prompt.Set(&push)
			}
		})
	})
	a.Client.On("prefs", func(json.RawMessage) {
		go func() {
			if err := a.fetchPrefs(); err != nil {
				log.Printf("[rove-native] prefs.get: %v", err)
			}
		}()
	})
	a.Client.On("mods", func(raw json.RawMessage) {
		panes := mods.ParsePanes(raw)
		a.Post(func() { a.ModPanes.Set(panes) })
	})
	return a
}

func (a *App) Attach(c *ui.Context) {
	a.mu.Lock()
	first := a.post == nil
	a.post = c.Post
	var queued []func()
	if first {
		queued = a.queue
		a.queue = nil
	}
	watch := !a.watching
	if watch {
		a.watching = true
	}
	a.mu.Unlock()
	for _, fn := range queued {
		c.Post(fn)
	}
	if watch {
		ui.Watch(func() string { return a.Page.Get() }, func(_, _ string) {
			a.saveBoot()
		})
		ui.Watch(func() string { return a.Selected.Get() }, func(_, _ string) {
			a.saveBoot()
		})
	}
}

func (a *App) Start() {
	a.once.Do(func() { a.Client.Start() })
}

func (a *App) Close() {
	a.mu.Lock()
	if a.closed {
		a.mu.Unlock()
		return
	}
	a.closed = true
	close(a.done)
	a.queue = nil
	a.mu.Unlock()
	a.Client.Close()
	if a.bootStop != nil {
		close(a.bootStop)
		<-a.bootDone
		a.bootStop = nil
	}
}

func (a *App) Post(fn func()) {
	a.mu.Lock()
	post := a.post
	if post == nil {
		if !a.closed {
			a.queue = append(a.queue, fn)
		}
		a.mu.Unlock()
		return
	}
	closed := a.closed
	a.mu.Unlock()
	if closed {
		return
	}
	post(fn)
}

// BlankPage is the page shown with nothing selected; AutoBlank says the app
// opened it by itself.
func (a *App) BlankPage() string { return a.blankPage }

func (a *App) AutoBlank() bool { return a.autoBlank }

func (a *App) IsOpen() bool {
	return a.Conn.Peek().Status == Open
}

func (a *App) Select(id string) {
	prev := a.Selected.Peek()
	changed := prev != id
	if changed {
		a.bootTab = ""
		a.autoBlank = false
		a.knownLive = liveTask(a.Tasks.Peek(), id)
		a.Selected.Set(id)
		a.recordVisit(id, "")
	}
	if id != "" {
		a.Page.Set("")
	}
	if !changed {
		return
	}
	a.saveBoot()
	if a.IsOpen() {
		go a.reportViewing(id)
	}
}

func (a *App) BootTab(taskID string) string {
	if taskID == "" || taskID != a.Selected.Peek() {
		return ""
	}
	return a.bootTab
}

func (a *App) SetBootTab(taskID, tabID string) {
	if taskID == "" || tabID == "" || taskID != a.Selected.Peek() {
		return
	}
	if a.bootTab == tabID {
		return
	}
	a.bootTab = tabID
	a.saveBoot()
	a.recordVisit(taskID, tabID)
}

func (a *App) beginSync() {
	a.mu.Lock()
	a.awaitingFirst = true
	a.mu.Unlock()
}

func (a *App) takeFirst() bool {
	a.mu.Lock()
	first := a.awaitingFirst
	a.awaitingFirst = false
	a.mu.Unlock()
	return first
}

func (a *App) saveBoot() {
	st := bootState{Selected: a.Selected.Peek(), Page: a.Page.Peek(), Tab: a.bootTab}
	a.bootMu.Lock()
	if st == a.bootLast {
		a.bootMu.Unlock()
		return
	}
	a.bootLast = st
	if a.StateDir == "" || a.bootWake == nil {
		a.bootMu.Unlock()
		return
	}
	cp := st
	a.bootPending = &cp
	select {
	case a.bootWake <- struct{}{}:
	default:
	}
	a.bootMu.Unlock()
}

func (a *App) runBootWriter() {
	defer close(a.bootDone)
	for {
		select {
		case <-a.bootWake:
		case <-a.bootStop:
			a.drainBoot()
			return
		}
		a.drainBoot()
	}
}

func (a *App) drainBoot() {
	for {
		a.bootMu.Lock()
		st := a.bootPending
		a.bootPending = nil
		a.bootMu.Unlock()
		if st == nil {
			return
		}
		writeBootState(a.StateDir, *st)
	}
}

func (a *App) reportViewing(id string) {
	var taskID any = id
	if id == "" {
		taskID = nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = a.request(ctx, "ui.viewing", map[string]any{"taskId": taskID, "attended": id != ""}, nil)
}

func (a *App) SelectedTask() (bridge.TaskRow, bool) {
	return a.Row(a.Selected.Get())
}

func liveTask(rows []bridge.TaskRow, id string) bool {
	if id == "" {
		return false
	}
	for i := range rows {
		if rows[i].ID == id && !rows[i].Deleting {
			return true
		}
	}
	return false
}

func (a *App) reconcileTasks(prev, rows []bridge.TaskRow) {
	first := a.takeFirst()
	sel := a.Selected.Peek()
	wasLive := liveTask(prev, sel)
	nowLive := liveTask(rows, sel)
	if !nowLive {
		_, nowLive = archivedRow(a.Payload.Peek().Archived, sel)
	}
	deleted := false
	if sel != "" {
		if nowLive {
			a.knownLive = true
		} else if (wasLive || a.knownLive) && !first {
			a.Selected.Set("")
			sel = ""
			a.knownLive = false
			deleted = true
		}
	} else {
		a.knownLive = false
	}
	if a.Page.Peek() == "" {
		if sel != "" && !nowLive {
			if len(rows) > 0 && a.blankPage != "" {
				a.autoBlank = true
				a.Page.Set(a.blankPage)
			}
		} else if sel == "" && len(rows) > 0 && a.blankPage != "" {
			a.autoBlank = !deleted
			a.Page.Set(a.blankPage)
		} else if sel != "" && nowLive {
			a.autoBlank = false
		}
	} else if a.autoBlank && sel != "" && nowLive && a.Page.Peek() == a.blankPage {
		a.Page.Set("")
		a.autoBlank = false
	}
	if deleted {
		a.autoBlank = false
		if a.Page.Peek() == "" && a.blankPage != "" {
			a.Page.Set(a.blankPage)
		}
	}
	a.saveBoot()
}

func (a *App) resync() {
	a.mu.Lock()
	a.resyncGen++
	gen := a.resyncGen
	a.mu.Unlock()
	go a.resyncPrefs(gen)
	go a.resyncTasks(gen)
	go a.fetchMods()
}

func (a *App) alive(gen int) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return !a.closed && a.resyncGen == gen
}

func (a *App) retryDelay(attempt int) time.Duration {
	if len(a.retryBackoff) == 0 {
		return 0
	}
	return a.retryBackoff[min(attempt, len(a.retryBackoff)-1)]
}

func (a *App) sleepAlive(gen int, d time.Duration) bool {
	if d <= 0 {
		return a.alive(gen)
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return a.alive(gen)
	case <-a.done:
		return false
	}
}

func (a *App) fetchMods() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		Mods []struct {
			ID        string `json:"id"`
			Installed bool   `json:"installed"`
		} `json:"mods"`
	}
	if err := a.request(ctx, "builtinMods.list", map[string]any{}, &reply); err != nil {
		return
	}
	next := make(map[string]bool, len(reply.Mods))
	for _, m := range reply.Mods {
		next[m.ID] = m.Installed
	}
	a.Post(func() { a.Mods.Set(next) })
}

func (a *App) resyncPrefs(gen int) {
	for attempt := 0; a.alive(gen); attempt++ {
		err := a.fetchPrefs()
		if err == nil {
			return
		}
		log.Printf("[rove-native] prefs.get: %v", err)
		if !a.sleepAlive(gen, a.retryDelay(attempt)) {
			return
		}
	}
}

func (a *App) resyncTasks(gen int) {
	for attempt := 0; a.alive(gen); attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		var payload Payload
		err := a.request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload)
		cancel()
		if err == nil {
			a.Post(func() { a.applyPayload(payload) })
			return
		}
		log.Printf("[rove-native] tasks.subscribe: %v", err)
		if !a.sleepAlive(gen, a.retryDelay(attempt)) {
			return
		}
	}
}

func (a *App) RefreshTasks() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var payload Payload
		if err := a.request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload); err != nil {
			log.Printf("[rove-native] tasks.subscribe: %v", err)
			return
		}
		a.Post(func() { a.applyPayload(payload) })
	}()
}

func gateRows(gates []Gate) []bridge.GateRow {
	if len(gates) == 0 {
		return nil
	}
	out := make([]bridge.GateRow, len(gates))
	for i, g := range gates {
		row := bridge.GateRow{
			ID: g.ID, TaskID: g.TaskID, TabID: g.TabID, Question: g.Question,
			Recommended: g.Recommended, Context: g.Context, Group: g.Group,
			Status: g.Status, Held: g.Held, Unsure: g.Unsure,
			CreatedAt: g.CreatedAt, Label: g.Label,
		}
		if len(g.Options) > 0 {
			row.Options = make([]bridge.GateOption, len(g.Options))
			for j, option := range g.Options {
				row.Options[j] = bridge.GateOption{Key: option.Key, Label: option.Label, Detail: option.Detail}
			}
		}
		if g.Answer != nil {
			row.Answer = &bridge.GateAnswer{Option: g.Answer.Option, Text: g.Answer.Text}
		}
		out[i] = row
	}
	return out
}

func (a *App) applyPayload(payload Payload) {
	rows := make([]bridge.TaskRow, len(payload.Tasks))
	for i := range payload.Tasks {
		rows[i] = payload.Tasks[i].Row()
	}
	a.keepArchived(&payload)
	prev := a.Tasks.Peek()
	a.Tasks.Set(rows)
	a.Payload.Set(payload)
	a.Attention.Set(payload.Attention)
	a.Gates.Set(gateRows(payload.Gates))
	a.Loaded.Set(true)
	a.reconcileTasks(prev, rows)
	a.hooksMu.Lock()
	hooks := append([]func(Payload){}, a.payloadHooks...)
	a.hooksMu.Unlock()
	for _, fn := range hooks {
		fn(payload)
	}
	a.notifyInboxHooks(payload, a.Tabs.Peek())
	go a.fetchTabs(payload)
}

func (a *App) OnInbox(fn func(Payload, map[string][]Tab)) func() {
	a.hooksMu.Lock()
	a.inboxHooks = append(a.inboxHooks, fn)
	a.hooksMu.Unlock()
	return func() {}
}

func (a *App) notifyInboxHooks(payload Payload, tabs map[string][]Tab) {
	a.hooksMu.Lock()
	hooks := append([]func(Payload, map[string][]Tab){}, a.inboxHooks...)
	a.hooksMu.Unlock()
	for _, fn := range hooks {
		fn(payload, tabs)
	}
}

func (a *App) fetchTabs(payload Payload) {
	ids := map[string]bool{}
	for _, row := range payload.Attention {
		if row.TaskID != "" {
			ids[row.TaskID] = true
		}
	}
	for _, gate := range payload.Gates {
		if gate.TaskID != "" {
			ids[gate.TaskID] = true
		}
	}
	for _, task := range payload.Tasks {
		if slices.ContainsFunc(a.Visits.Peek(), func(v Visit) bool { return v.TaskID == task.ID }) {
			ids[task.ID] = true
		}
	}
	if len(ids) == 0 {
		return
	}
	have := a.Tabs.Peek()
	var need []string
	for id := range ids {
		if _, ok := have[id]; !ok {
			need = append(need, id)
		}
	}
	if len(need) == 0 {
		return
	}
	sort.Strings(need)
	if len(need) > 200 {
		need = need[:200]
	}
	a.mu.Lock()
	if a.tabsBusy {
		a.mu.Unlock()
		return
	}
	a.tabsBusy = true
	a.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		TabsByTask map[string][]Tab `json:"tabsByTask"`
	}
	err := a.request(ctx, "tasks.tabs", map[string]any{"taskIds": need}, &reply)
	a.mu.Lock()
	a.tabsBusy = false
	a.mu.Unlock()
	if err != nil || len(reply.TabsByTask) == 0 {
		return
	}
	a.Post(func() {
		next := make(map[string][]Tab, len(a.Tabs.Peek())+len(reply.TabsByTask))
		for id, list := range a.Tabs.Peek() {
			next[id] = list
		}
		for id, list := range reply.TabsByTask {
			next[id] = list
		}
		a.Tabs.Set(next)
		a.notifyInboxHooks(a.Payload.Peek(), next)
	})
}

const (
	defaultUIFontSize        = 14.0
	defaultWorkingBorder     = "flow"
	defaultKeyHints          = true
	defaultTermFontSize      = 15.0
	defaultTermFontWeight    = 400
	defaultTermLineHeight    = 115.0
	defaultTermLetterSpacing = 0.0
	defaultTabStrip          = "never"
	defaultSplitStyle        = "line"
	defaultScrollbackRows    = 1000
	defaultTermCursorStyle   = "block"
	defaultSoundVolume       = 0.4
)

func prefFloat(raw map[string]json.RawMessage, key string, fallback float64) float64 {
	data, ok := raw[key]
	if !ok || len(data) == 0 {
		return fallback
	}
	var value float64
	if json.Unmarshal(data, &value) != nil || value < 0 {
		return fallback
	}
	return value
}

func uiFontSizeFrom(raw map[string]json.RawMessage) float64 {
	size := prefFloat(raw, "uiFontSize", defaultUIFontSize)
	if size <= 0 {
		return defaultUIFontSize
	}
	return size
}

func termFontSizeFrom(raw map[string]json.RawMessage) float64 {
	size := prefFloat(raw, "termFontSize", defaultTermFontSize)
	if size <= 0 {
		return defaultTermFontSize
	}
	return size
}

func termFontWeightFrom(raw map[string]json.RawMessage) int {
	weight := int(prefFloat(raw, "termFontWeight", defaultTermFontWeight))
	if weight != 400 && weight != 500 && weight != 600 {
		return defaultTermFontWeight
	}
	return weight
}

func prefString(raw map[string]json.RawMessage, key string) string {
	data, ok := raw[key]
	if !ok || len(data) == 0 {
		return ""
	}
	var value string
	if json.Unmarshal(data, &value) != nil {
		return ""
	}
	return value
}

func prefBool(raw map[string]json.RawMessage, key string, fallback bool) bool {
	data, ok := raw[key]
	if !ok || len(data) == 0 {
		return fallback
	}
	var value bool
	if json.Unmarshal(data, &value) != nil {
		return fallback
	}
	return value
}

func workingBorderFrom(raw map[string]json.RawMessage) string {
	value := prefString(raw, "workingBorder")
	if value == "flow" || value == "still" {
		return value
	}
	return defaultWorkingBorder
}

func prefInt(raw map[string]json.RawMessage, key string, fallback int) int {
	data, ok := raw[key]
	if !ok || len(data) == 0 {
		return fallback
	}
	var value int
	if json.Unmarshal(data, &value) != nil || value <= 0 {
		return fallback
	}
	return value
}

func prefChoice(raw map[string]json.RawMessage, key, fallback string, choices ...string) string {
	value := prefString(raw, key)
	for _, choice := range choices {
		if value == choice {
			return value
		}
	}
	return fallback
}

func PrefsFrom(reply bridge.PrefsReply) Prefs {
	mode := reply.String("themeMode")
	if mode == "" {
		mode = "auto"
	}
	return Prefs{
		Locale:              reply.String("locale"),
		ThemeMode:           mode,
		ThemeLight:          reply.String("themeLight"),
		ThemeDark:           reply.String("themeDark"),
		FocusAccent:         reply.String("focusAccent"),
		UIFontSize:          uiFontSizeFrom(reply.Prefs),
		WorkingBorder:       workingBorderFrom(reply.Prefs),
		KeyHints:            prefBool(reply.Prefs, "keyHints", defaultKeyHints),
		RailFoldShowsActive: prefBool(reply.Prefs, "railFoldShowsActive", true),
		MonoFont:            prefString(reply.Prefs, "monoFont"),
		UIFont:              prefString(reply.Prefs, "uiFont"),
		TermFontSize:        termFontSizeFrom(reply.Prefs),
		TermFontWeight:      termFontWeightFrom(reply.Prefs),
		TermLineHeight:      prefFloat(reply.Prefs, "termLineHeight", defaultTermLineHeight),
		TermLetterSpacing:   prefFloat(reply.Prefs, "termLetterSpacing", defaultTermLetterSpacing),
		TabStrip:            prefChoice(reply.Prefs, "tabStrip", defaultTabStrip, "never", "multipleOnly", "always"),
		SplitStyle:          prefChoice(reply.Prefs, "splitStyle", defaultSplitStyle, "box", "line", "rail", "rule"),
		ScrollbackRows:      prefInt(reply.Prefs, "scrollbackRows", defaultScrollbackRows),
		FontLigatures:       prefBool(reply.Prefs, "fontLigatures", true),
		TermCursorStyle:     prefChoice(reply.Prefs, "termCursorStyle", defaultTermCursorStyle, "block", "bar", "underline"),
		TermCursorBlink:     prefBool(reply.Prefs, "termCursorBlink", true),
		Toast:               prefBool(reply.Prefs, "toast", true),
		Sound:               prefBool(reply.Prefs, "sound", true),
		SoundVolume:         prefFloat(reply.Prefs, "soundVolume", defaultSoundVolume),
		CrossTask:           prefBool(reply.Prefs, "crossTask", true),
		FinishedAlerts:      prefBool(reply.Prefs, "finishedAlerts", true),
		SessionWave:         prefBool(reply.Prefs, "sessionWave", true),
		StatusMark:          prefChoice(reply.Prefs, "statusMark", "both", "engine", "both", "dots"),
		RailRowHeight:       float32(min(max(prefInt(reply.Prefs, "railRowHeight", 32), 24), 44)),
		RunningTitle:        prefChoice(reply.Prefs, "runningTitle", "shimmer", "shimmer", "still"),
	}
}

func (a *App) fetchPrefs() error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply bridge.PrefsReply
	if err := a.request(ctx, "prefs.get", nil, &reply); err != nil {
		return err
	}
	pals := theme.PalettesFrom(reply, reply.String("focusAccent"))
	prefs := PrefsFrom(reply)
	if prefs.ThemeMode == "" {
		prefs.ThemeMode = "auto"
	}
	a.Post(func() {
		a.Palettes.Set(pals)
		a.Prefs.Set(prefs)
		a.ApplyLocale()
	})
	return nil
}

// ApplyLocale shows the language the settings name, unless one was forced at start.
func (a *App) ApplyLocale() {
	loc := a.Locale
	if loc == "" {
		loc = a.Prefs.Peek().Locale
	}
	loc = i18n.Normalize(loc)
	i18n.Set(loc)
	mygo.App.SetLocale(loc)
}
