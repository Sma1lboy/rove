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
}

func New(cfg bridge.Config, localeOverride string, initialPage ...string) *App {
	pals := theme.DefaultPalettes()
	page := ""
	if len(initialPage) > 0 {
		page = initialPage[0]
	}
	a := &App{
		Client:    bridge.NewClient(cfg),
		BridgeURL: cfg.URL,
		Locale:    localeOverride,
		Conn:      ui.NewSignal(Conn{Status: Connecting}),
		Tasks:     ui.NewSignalFunc([]bridge.TaskRow(nil), slices.Equal),
		Gates:     ui.NewSignalFunc([]bridge.GateRow(nil), func(a, b []bridge.GateRow) bool { return reflect.DeepEqual(a, b) }),
		Selected:  ui.NewSignal(""),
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
		Page:         ui.NewSignal(page),
		RightPanel:   ui.NewSignal(""),
		SidebarOpen:  ui.NewSignal(true),
		PaletteOpen:  ui.NewSignal(false),
		done:         make(chan struct{}),
		retryBackoff: []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second},
	}
	if dir := strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR")); dir != "" {
		a.StateDir = dir
	} else if dir, err := os.UserConfigDir(); err == nil {
		a.StateDir = filepath.Join(dir, "rove-native")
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
			a.Tasks.Set(payload.Tasks)
			a.Gates.Set(payload.Gates)
			a.ensureSelected()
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
	a.mu.Unlock()
	for _, fn := range queued {
		c.Post(fn)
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
		return
	}
	a.Selected.Set(id)
	if a.IsOpen() {
		go a.reportViewing(id)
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
	id := a.Selected.Get()
	for _, t := range a.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func (a *App) ensureSelected() {
	rows := a.Tasks.Peek()
	sel := a.Selected.Peek()
	if sel != "" {
		for i := range rows {
			if rows[i].ID == sel {
				return
			}
		}
	}
	if len(rows) == 0 {
		if sel != "" {
			a.Selected.Set("")
		}
		return
	}
	a.Selected.Set(rows[0].ID)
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
				a.Tasks.Set(payload.Tasks)
				a.Gates.Set(payload.Gates)
				a.ensureSelected()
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
