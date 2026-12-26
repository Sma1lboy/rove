package settings

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type infoData struct {
	EditorCustomSet    bool     `json:"editorCustomSet"`
	WorktreeCustomPath string   `json:"worktreeCustomPath"`
	Shells             []string `json:"shells"`
	ShellDefault       string   `json:"shellDefault"`
}

type snap struct {
	values  map[string]json.RawMessage
	options map[string]json.RawMessage
	info    infoData
	themes  []bridge.ThemeEntry
}

func (s snap) clone() snap {
	out := snap{
		values:  make(map[string]json.RawMessage, len(s.values)),
		options: make(map[string]json.RawMessage, len(s.options)),
		info:    s.info,
		themes:  s.themes,
	}
	for k, v := range s.values {
		out.values[k] = v
	}
	for k, v := range s.options {
		out.options[k] = v
	}
	return out
}

func (s snap) raw(key string) json.RawMessage {
	if s.values == nil {
		return nil
	}
	return s.values[key]
}

func (s snap) str(key, fallback string) string {
	var v string
	if json.Unmarshal(s.raw(key), &v) == nil && v != "" {
		return v
	}
	return fallback
}

func (s snap) hasStr(key string) bool {
	var v string
	return json.Unmarshal(s.raw(key), &v) == nil
}

func (s snap) scalarStr(key, fallback string) string {
	raw := s.raw(key)
	if len(raw) == 0 {
		return fallback
	}
	var v string
	if json.Unmarshal(raw, &v) == nil {
		if v == "" {
			return fallback
		}
		return v
	}
	var num json.Number
	if json.Unmarshal(raw, &num) == nil {
		return num.String()
	}
	var b bool
	if json.Unmarshal(raw, &b) == nil {
		return strconv.FormatBool(b)
	}
	return fallback
}

func (s snap) boolv(key string, fallback bool) bool {
	var v bool
	if json.Unmarshal(s.raw(key), &v) == nil {
		return v
	}
	return fallback
}

func (s snap) num(key string, fallback float64) float64 {
	var v float64
	if json.Unmarshal(s.raw(key), &v) == nil {
		return v
	}
	return fallback
}

func (s snap) intv(key string, fallback int) int {
	var v float64
	if json.Unmarshal(s.raw(key), &v) == nil {
		return int(v)
	}
	return fallback
}

func (s snap) list(key string) []string {
	var arr []string
	if json.Unmarshal(s.raw(key), &arr) == nil {
		return arr
	}
	return nil
}

func (s snap) optionList(key string) []string {
	raw, ok := s.options[key]
	if !ok {
		return nil
	}
	var arr []json.RawMessage
	if json.Unmarshal(raw, &arr) != nil {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		var str string
		if json.Unmarshal(item, &str) == nil {
			out = append(out, str)
			continue
		}
		var num json.Number
		if json.Unmarshal(item, &num) == nil {
			out = append(out, num.String())
			continue
		}
		var b bool
		if json.Unmarshal(item, &b) == nil {
			out = append(out, strconv.FormatBool(b))
		}
	}
	return out
}

func (s snap) optionRange(key string, defLo, defHi float64) (float64, float64) {
	raw, ok := s.options[key]
	if !ok {
		return defLo, defHi
	}
	var r struct {
		Min *float64 `json:"min"`
		Max *float64 `json:"max"`
	}
	if json.Unmarshal(raw, &r) != nil {
		return defLo, defHi
	}
	lo, hi := defLo, defHi
	if r.Min != nil {
		lo = *r.Min
	}
	if r.Max != nil {
		hi = *r.Max
	}
	return lo, hi
}

type model struct {
	app        *state.App
	registry   *feature.Registry
	ctx        *ui.Context
	snap       *ui.Signal[snap]
	loaded     *ui.Signal[int]
	err        *ui.Signal[string]
	section    *ui.Signal[string]
	query      *ui.Signal[string]
	mu         sync.Mutex
	seq        map[string]int
	loading    bool
	prevSide   bool
	prevSideOK bool
	ext        map[string]any
}

func (m *model) stateOf(key string, make func() any) any {
	m.mu.Lock()
	defer m.mu.Unlock()
	if v, ok := m.ext[key]; ok {
		return v
	}
	if m.ext == nil {
		m.ext = map[string]any{}
	}
	v := make()
	m.ext[key] = v
	return v
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*model{}
)

func modelFor(app *state.App, r *feature.Registry) *model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		if r != nil {
			m.registry = r
		}
		return m
	}
	m := &model{
		app:      app,
		registry: r,
		snap:     ui.NewSignalFunc(snap{values: map[string]json.RawMessage{}, options: map[string]json.RawMessage{}}, nil),
		loaded:   ui.NewSignal(0),
		err:      ui.NewSignal(""),
		section:  ui.NewSignal(firstSection()),
		query:    ui.NewSignal(""),
		seq:      map[string]int{},
		prevSide: true,
	}
	models[app] = m
	app.Client.On("prefs", func(json.RawMessage) {
		go m.reload()
	})
	app.Client.OnOpen(func() {
		go m.reload()
	})
	return m
}

func (m *model) start() {
	if m.loaded.Peek() == 0 {
		go m.reload()
	}
}

func (m *model) reload() {
	m.mu.Lock()
	if m.loading {
		m.mu.Unlock()
		return
	}
	m.loading = true
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		m.loading = false
		m.mu.Unlock()
	}()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var raw struct {
		Prefs   map[string]json.RawMessage `json:"prefs"`
		Options map[string]json.RawMessage `json:"options"`
		Info    infoData                   `json:"info"`
		Themes  []bridge.ThemeEntry        `json:"themes"`
	}
	err := m.app.Client.Request(ctx, "prefs.get", nil, &raw)
	m.app.Post(func() {
		if err != nil {
			if m.loaded.Peek() == 0 {
				m.err.Set(errorText(err))
				m.loaded.Set(2)
			}
			return
		}
		next := snap{values: raw.Prefs, options: raw.Options, info: raw.Info, themes: raw.Themes}
		if next.values == nil {
			next.values = map[string]json.RawMessage{}
		}
		if next.options == nil {
			next.options = map[string]json.RawMessage{}
		}
		m.snap.Set(next)
		m.err.Set("")
		m.loaded.Set(1)
		m.applySideEffects(next)
	})
}

func (m *model) current() snap {
	return m.snap.Peek()
}

func (m *model) applySideEffects(s snap) {
	accent := s.str("focusAccent", "primary")
	pals := theme.PalettesFrom(bridge.PrefsReply{Prefs: s.values, Themes: s.themes}, accent)
	m.app.Palettes.Set(pals)
	mode := s.str("themeMode", "auto")
	loc := s.str("locale", "")
	m.app.Prefs.Set(state.Prefs{
		Locale:      loc,
		ThemeMode:   mode,
		ThemeLight:  s.str("themeLight", ""),
		ThemeDark:   s.str("themeDark", ""),
		FocusAccent: accent,
	})
	if loc != "" {
		norm := i18n.Normalize(loc)
		m.app.Locale = norm
		i18n.Set(norm)
		mygo.App.SetLocale(norm)
	}
}

func errorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}

func (m *model) toast(message string) {
	if message == "" {
		return
	}
	run := func() {
		if m.ctx != nil {
			m.ctx.AddToast(ui.Toast{Title: message, Type: "error"})
		}
	}
	if m.ctx != nil {
		run()
	} else {
		m.app.Post(run)
	}
}

func (m *model) notify(message string) {
	if message == "" {
		return
	}
	run := func() {
		if m.ctx != nil {
			m.ctx.AddToast(ui.Toast{Title: message})
		}
	}
	if m.ctx != nil {
		run()
	} else {
		m.app.Post(run)
	}
}

func (m *model) setPref(key string, value any) {
	m.setPrefDone(key, value, nil)
}

func (m *model) setPrefDone(key string, value any, done func(ok bool)) {
	raw, err := json.Marshal(value)
	if err != nil {
		return
	}
	before := m.snap.Peek()
	beforeRaw, had := before.values[key]
	next := before.clone()
	next.values[key] = raw
	m.mu.Lock()
	m.seq[key]++
	seq := m.seq[key]
	m.mu.Unlock()
	m.snap.Set(next)
	m.applySideEffects(next)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Prefs map[string]json.RawMessage `json:"prefs"`
		}
		reqErr := m.app.Client.Request(ctx, "prefs.set", map[string]any{"key": key, "value": value}, &reply)
		m.app.Post(func() {
			m.mu.Lock()
			current := m.seq[key]
			m.mu.Unlock()
			if current != seq {
				return
			}
			if reqErr != nil {
				rolled := m.snap.Peek().clone()
				if had {
					rolled.values[key] = beforeRaw
				} else {
					delete(rolled.values, key)
				}
				m.snap.Set(rolled)
				m.applySideEffects(rolled)
				m.toast(errorText(reqErr))
				if done != nil {
					done(false)
				}
				return
			}
			if reply.Prefs != nil {
				saved := m.snap.Peek().clone()
				saved.values = reply.Prefs
				m.snap.Set(saved)
				m.applySideEffects(saved)
			}
			if done != nil {
				done(true)
			}
		})
	}()
}

func (m *model) openSettings(app *state.App) {
	if app.Page.Peek() == "settings" {
		return
	}
	m.prevSide = app.SidebarOpen.Peek()
	m.prevSideOK = true
	app.Page.Set("settings")
	app.SidebarOpen.Set(false)
}

func (m *model) closeSettings(app *state.App) {
	app.Page.Set("")
	m.restoreSidebar(app)
}

func (m *model) restoreSidebar(app *state.App) {
	if !m.prevSideOK {
		return
	}
	m.prevSideOK = false
	app.SidebarOpen.Set(m.prevSide)
}

func (m *model) back(app *state.App) {
	if strings.TrimSpace(m.query.Peek()) != "" {
		m.query.Set("")
		return
	}
	m.closeSettings(app)
}

func (m *model) searching() bool {
	return strings.TrimSpace(m.query.Peek()) != ""
}
