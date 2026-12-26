package state

import (
	"context"
	"encoding/json"
	"log"
	"slices"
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
	Locale      string
	ThemeMode   string
	ThemeLight  string
	ThemeDark   string
	FocusAccent string
}

type App struct {
	Client *bridge.Client
	Locale string

	Conn     *ui.Signal[Conn]
	Tasks    *ui.Signal[[]bridge.TaskRow]
	Selected *ui.Signal[string]
	Prefs    *ui.Signal[Prefs]
	Palettes *ui.Signal[theme.Palettes]
	Palette  *ui.Signal[theme.Palette]

	mu     sync.Mutex
	post   func(func())
	once   sync.Once
	closed bool
}

func New(cfg bridge.Config, localeOverride string) *App {
	pals := theme.DefaultPalettes()
	a := &App{
		Client:   bridge.NewClient(cfg),
		Locale:   localeOverride,
		Conn:     ui.NewSignal(Conn{Status: Connecting}),
		Tasks:    ui.NewSignalFunc([]bridge.TaskRow(nil), slices.Equal),
		Selected: ui.NewSignal(""),
		Prefs:    ui.NewSignal(Prefs{Locale: "zh", ThemeMode: "auto"}),
		Palettes: ui.NewSignal(pals),
		Palette:  ui.NewSignal(pals.Dark),
	}
	loc := "zh"
	if localeOverride != "" {
		loc = i18n.Normalize(localeOverride)
		a.Locale = loc
	}
	i18n.Set(loc)
	a.Client.OnStatus(func(s bridge.Status) {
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
			a.ensureSelected()
		})
	})
	a.Client.On("prefs", func(json.RawMessage) {
		go a.fetchPrefs()
	})
	return a
}

func (a *App) Attach(c *ui.Context) {
	a.mu.Lock()
	a.post = c.Post
	a.mu.Unlock()
}

func (a *App) Start() {
	a.once.Do(func() { a.Client.Start() })
}

func (a *App) Close() {
	a.mu.Lock()
	a.closed = true
	a.mu.Unlock()
	a.Client.Close()
}

func (a *App) Post(fn func()) {
	a.mu.Lock()
	post := a.post
	a.mu.Unlock()
	if post == nil {
		fn()
		return
	}
	post(fn)
}

func (a *App) IsOpen() bool {
	return a.Conn.Peek().Status == Open
}

func (a *App) Select(id string) {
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
	_ = a.Client.Request(ctx, "ui.viewing", map[string]any{"taskId": taskID, "attended": id != ""}, nil)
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
	if err := a.fetchPrefs(); err != nil {
		log.Printf("[rove-native] prefs.get: %v", err)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var payload bridge.TasksPayload
	if err := a.Client.Request(ctx, "tasks.subscribe", map[string]any{"archived": "later"}, &payload); err != nil {
		log.Printf("[rove-native] tasks.subscribe: %v", err)
		return
	}
	a.Post(func() {
		a.Tasks.Set(payload.Tasks)
		a.ensureSelected()
	})
}

func (a *App) fetchPrefs() error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply bridge.PrefsReply
	if err := a.Client.Request(ctx, "prefs.get", nil, &reply); err != nil {
		return err
	}
	pals := theme.PalettesFrom(reply, reply.String("focusAccent"))
	prefs := Prefs{
		Locale:      reply.String("locale"),
		ThemeMode:   reply.String("themeMode"),
		ThemeLight:  reply.String("themeLight"),
		ThemeDark:   reply.String("themeDark"),
		FocusAccent: reply.String("focusAccent"),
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
