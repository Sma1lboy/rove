package state

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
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
	Locale            string
	ThemeMode         string
	ThemeLight        string
	ThemeDark         string
	FocusAccent       string
	UIFontSize        float64
	MonoFont          string
	TermFontSize      float64
	TermFontWeight    int
	TermLineHeight    float64
	TermLetterSpacing float64
}

type bootState struct {
	Selected string `json:"selected,omitempty"`
	Page     string `json:"page,omitempty"`
}

var bootFileMu sync.Mutex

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

	Conn        *ui.Signal[Conn]
	Tasks       *ui.Signal[[]bridge.TaskRow]
	Gates       *ui.Signal[[]bridge.GateRow]
	Selected    *ui.Signal[string]
	Prefs       *ui.Signal[Prefs]
	Palettes    *ui.Signal[theme.Palettes]
	Palette     *ui.Signal[theme.Palette]
	Page        *ui.Signal[string]
	PageArg     *ui.Signal[string]
	RightPanel  *ui.Signal[string]
	SidebarOpen *ui.Signal[bool]
	PaletteOpen *ui.Signal[bool]
	HoldPlace   func()

	mu           sync.Mutex
	post         func(func())
	queue        []func()
	once         sync.Once
	closed       bool
	done         chan struct{}
	resyncGen    int
	retryBackoff []time.Duration
	request      func(ctx context.Context, op string, args any, out any) error
	blankPage    string
	tasksSeen    bool
	watching     bool
}

func New(cfg bridge.Config, localeOverride string, initialPage ...string) *App {
	pals := theme.DefaultPalettes()
	blankPage := ""
	if len(initialPage) > 0 {
		blankPage = initialPage[0]
	}
	stateDir := strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR"))
	saved := loadBootState(stateDir)
	a := &App{
		Client:    bridge.NewClient(cfg),
		BridgeURL: cfg.URL,
		Locale:    localeOverride,
		Conn:      ui.NewSignal(Conn{Status: Connecting}),
		Tasks:     ui.NewSignalFunc([]bridge.TaskRow(nil), slices.Equal),
		Gates:     ui.NewSignalFunc([]bridge.GateRow(nil), func(a, b []bridge.GateRow) bool { return reflect.DeepEqual(a, b) }),
		Selected:  ui.NewSignal(saved.Selected),
		Prefs: ui.NewSignal(Prefs{
			Locale:            "zh",
			ThemeMode:         "auto",
			UIFontSize:        defaultUIFontSize,
			TermFontSize:      defaultTermFontSize,
			TermFontWeight:    defaultTermFontWeight,
			TermLineHeight:    defaultTermLineHeight,
			TermLetterSpacing: defaultTermLetterSpacing,
		}),
		Palettes:     ui.NewSignal(pals),
		Palette:      ui.NewSignal(pals.Dark),
		Page:         ui.NewSignal(saved.Page),
		PageArg:      ui.NewSignal(""),
		RightPanel:   ui.NewSignal(""),
		SidebarOpen:  ui.NewSignal(true),
		PaletteOpen:  ui.NewSignal(false),
		done:         make(chan struct{}),
		retryBackoff: []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second},
		StateDir:     stateDir,
		blankPage:    blankPage,
	}
	a.request = a.Client.Request
	loc := "zh"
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
		go a.resync()
	})
	a.Client.On("tasks", func(raw json.RawMessage) {
		var payload bridge.TasksPayload
		if json.Unmarshal(raw, &payload) != nil {
			return
		}
		a.Post(func() {
			a.ApplyTasks(payload.Tasks)
			a.Gates.Set(payload.Gates)
		})
	})
	a.Client.On("prefs", func(json.RawMessage) {
		go func() {
			if err := a.fetchPrefs(); err != nil {
				log.Printf("[rove-native] prefs.get: %v", err)
			}
		}()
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
		ui.WatchFunc(func() []bridge.TaskRow { return a.Tasks.Get() }, func(rows, prev []bridge.TaskRow) {
			if !a.TasksLoaded() && len(rows) == 0 {
				return
			}
			a.reconcileTasks(prev, rows)
		}, slices.Equal)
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

func (a *App) IsOpen() bool {
	return a.Conn.Peek().Status == Open
}

func (a *App) Select(id string) {
	if id != "" {
		a.Page.Set("")
	}
	if a.Selected.Peek() == id {
		a.saveBoot()
		return
	}
	a.Selected.Set(id)
	a.saveBoot()
	if a.IsOpen() {
		go a.reportViewing(id)
	}
}

func (a *App) saveBoot() {
	saveBootState(a.StateDir, bootState{Selected: a.Selected.Peek(), Page: a.Page.Peek()})
}

func (a *App) TasksLoaded() bool {
	return a.tasksSeen
}

func (a *App) ApplyTasks(rows []bridge.TaskRow) {
	prev := a.Tasks.Peek()
	a.Tasks.Set(rows)
	a.reconcileTasks(prev, rows)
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
	id := a.Selected.Get()
	for _, t := range a.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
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
	a.tasksSeen = true
	sel := a.Selected.Peek()
	wasLive := liveTask(prev, sel)
	nowLive := liveTask(rows, sel)
	if sel != "" && !nowLive {
		a.Selected.Set("")
		sel = ""
	}
	if a.Page.Peek() == "" {
		if wasLive && !nowLive {
			if a.blankPage != "" {
				a.Page.Set(a.blankPage)
			}
		} else if sel == "" && len(rows) > 0 && a.blankPage != "" {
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
		var payload bridge.TasksPayload
		err := a.request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload)
		cancel()
		if err == nil {
			a.Post(func() {
				a.ApplyTasks(payload.Tasks)
				a.Gates.Set(payload.Gates)
			})
			return
		}
		log.Printf("[rove-native] tasks.subscribe: %v", err)
		if !a.sleepAlive(gen, a.retryDelay(attempt)) {
			return
		}
	}
}

const (
	defaultUIFontSize        = 14.0
	defaultTermFontSize      = 15.0
	defaultTermFontWeight    = 400
	defaultTermLineHeight    = 115.0
	defaultTermLetterSpacing = 0.0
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

func (a *App) fetchPrefs() error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply bridge.PrefsReply
	if err := a.request(ctx, "prefs.get", nil, &reply); err != nil {
		return err
	}
	pals := theme.PalettesFrom(reply, reply.String("focusAccent"))
	prefs := Prefs{
		Locale:            reply.String("locale"),
		ThemeMode:         reply.String("themeMode"),
		ThemeLight:        reply.String("themeLight"),
		ThemeDark:         reply.String("themeDark"),
		FocusAccent:       reply.String("focusAccent"),
		UIFontSize:        uiFontSizeFrom(reply.Prefs),
		MonoFont:          prefString(reply.Prefs, "monoFont"),
		TermFontSize:      termFontSizeFrom(reply.Prefs),
		TermFontWeight:    termFontWeightFrom(reply.Prefs),
		TermLineHeight:    prefFloat(reply.Prefs, "termLineHeight", defaultTermLineHeight),
		TermLetterSpacing: prefFloat(reply.Prefs, "termLetterSpacing", defaultTermLetterSpacing),
	}
	if prefs.ThemeMode == "" {
		prefs.ThemeMode = "auto"
	}
	a.Post(func() {
		a.Palettes.Set(pals)
		a.Prefs.Set(prefs)
		a.applyLocale()
	})
	return nil
}

func (a *App) applyLocale() {
	loc := "zh"
	if a.Locale != "" {
		loc = a.Locale
	}
	i18n.Set(loc)
	mygo.App.SetLocale(i18n.Normalize(loc))
}
