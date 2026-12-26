package settings

import (
	"context"
	"maps"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type engineProfile struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

type engineInfo struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	Builtin      bool            `json:"builtin"`
	Custom       bool            `json:"custom"`
	Enabled      bool            `json:"enabled"`
	IsDefault    bool            `json:"isDefault"`
	CanBeDefault bool            `json:"canBeDefault"`
	Binary       string          `json:"binary"`
	Command      string          `json:"command"`
	CommandIsOwn bool            `json:"commandIsOwn"`
	Customized   bool            `json:"customized"`
	RenamedFrom  *string         `json:"renamedFrom"`
	Protocol     *string         `json:"protocol"`
	BinaryFound  *bool           `json:"binaryFound"`
	Install      *string         `json:"install"`
	BinaryPath   *string         `json:"binaryPath"`
	Login        string          `json:"login"`
	Hooks        string          `json:"hooks"`
	Markers      bool            `json:"markers"`
	Screen       bool            `json:"screen"`
	ConfigIssue  string          `json:"configIssue"`
	Skill        string          `json:"skill"`
	Profilable   bool            `json:"profilable"`
	Profiles     []engineProfile `json:"profiles"`
}

type enginesData struct {
	DefaultID string       `json:"defaultId"`
	Engines   []engineInfo `json:"engines"`
}

func (e engineInfo) listed() bool {
	if e.BinaryFound != nil && !*e.BinaryFound {
		return e.Custom || e.Customized || e.IsDefault
	}
	return true
}

type engineTone string

const (
	toneReady     engineTone = "ready"
	toneAttention engineTone = "attention"
	toneError     engineTone = "error"
	toneAbsent    engineTone = "absent"
)

func engineHealthOf(e engineInfo) (string, engineTone) {
	if e.BinaryFound == nil {
		return "settings.engines.statusUnknown", toneAbsent
	}
	if !*e.BinaryFound {
		if e.Custom || e.Customized {
			return "settings.engines.statusNotOnPath", toneAttention
		}
		return "settings.engines.statusAbsent", toneAbsent
	}
	if e.ConfigIssue != "" {
		return "settings.engines.statusIntegrationBlocked", toneError
	}
	if e.Login == "no" {
		return "settings.engines.statusSignIn", toneAttention
	}
	if e.Hooks == "outdated" {
		return "settings.engines.statusIntegrationOutdated", toneAttention
	}
	if e.Hooks == "not-installed" {
		return "settings.engines.statusIntegrationMissing", toneAttention
	}
	return "settings.engines.statusReady", toneReady
}

type engineState struct {
	app              *state.App
	ctx              *ui.Context
	data             *ui.Signal[enginesData]
	loaded           *ui.Signal[int]
	err              *ui.Signal[string]
	order            *ui.Signal[[]string]
	expanded         *ui.Signal[string]
	absentOpen       *ui.Signal[bool]
	iconSet          *ui.Signal[map[string]icons.EngineIcon]
	editOpen         *ui.Signal[bool]
	editKind         *ui.Signal[string]
	editID           *ui.Signal[string]
	editName         *ui.Signal[string]
	editText         *ui.Signal[string]
	editErr          *ui.Signal[string]
	integrationsBusy *ui.Signal[bool]
	mu               sync.Mutex
	started          bool
	loading          bool
	pending          bool
}

func enginesFor(m *model) *engineState {
	return m.stateOf("engines", func() any {
		es := newEngineState(m.app)
		m.app.Client.OnOpen(func() { es.onOpen() })
		return es
	}).(*engineState)
}

func newEngineState(app *state.App) *engineState {
	return &engineState{
		app:        app,
		data:       ui.NewSignalFunc(enginesData{}, nil),
		loaded:     ui.NewSignal(0),
		err:        ui.NewSignal(""),
		order:      ui.NewSignalFunc([]string(nil), nil),
		expanded:   ui.NewSignal(""),
		absentOpen: ui.NewSignal(false),
		iconSet: ui.NewSignalFunc(map[string]icons.EngineIcon{}, func(a, b map[string]icons.EngineIcon) bool {
			return maps.EqualFunc(a, b, func(x, y icons.EngineIcon) bool { return x.SVG == y.SVG && x.Img == y.Img })
		}),
		editOpen:         ui.NewSignal(false),
		editKind:         ui.NewSignal(""),
		editID:           ui.NewSignal(""),
		editName:         ui.NewSignal(""),
		editText:         ui.NewSignal(""),
		editErr:          ui.NewSignal(""),
		integrationsBusy: ui.NewSignal(false),
	}
}

func (es *engineState) ensure() {
	es.mu.Lock()
	if es.started {
		es.mu.Unlock()
		return
	}
	es.started = true
	es.mu.Unlock()
	go es.load()
	go es.loadIcons()
}

func (es *engineState) onOpen() {
	es.mu.Lock()
	started := es.started
	es.mu.Unlock()
	if started {
		go es.load()
		go es.loadIcons()
	}
}

func (es *engineState) loadIcons() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Engines []struct {
			ID   string               `json:"id"`
			Icon *icons.RawEngineIcon `json:"icon"`
		} `json:"engines"`
	}
	if err := es.app.Client.Request(ctx, "engines.list", map[string]any{"all": true}, &reply); err != nil {
		return
	}
	all := make(map[string]icons.EngineIcon, len(reply.Engines))
	for _, engine := range reply.Engines {
		icon := icons.ParseEngineIcon(engine.Icon)
		if engine.ID != "" && (icon.SVG != nil || icon.Img != nil) {
			all[engine.ID] = icon
		}
	}
	es.app.Post(func() { es.iconSet.Set(all) })
}

func (es *engineState) load() {
	es.mu.Lock()
	if es.loading {
		es.pending = true
		es.mu.Unlock()
		return
	}
	es.loading = true
	es.mu.Unlock()
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		var data enginesData
		err := es.app.Client.Request(ctx, "engines.settings", nil, &data)
		cancel()
		es.app.Post(func() {
			if err != nil {
				if es.loaded.Peek() == 0 {
					es.err.Set(errorText(err))
					es.loaded.Set(2)
				}
				return
			}
			es.data.Set(data)
			es.err.Set("")
			es.loaded.Set(1)
		})
		es.mu.Lock()
		if !es.pending {
			es.loading = false
			es.mu.Unlock()
			return
		}
		es.pending = false
		es.mu.Unlock()
	}
}

func (es *engineState) toast(message string) {
	if message == "" || es.ctx == nil {
		return
	}
	es.ctx.AddToast(ui.Toast{Title: message, Type: "error"})
}

func (es *engineState) notify(message string) {
	if message == "" || es.ctx == nil {
		return
	}
	es.ctx.AddToast(ui.Toast{Title: message})
}

func (es *engineState) find(id string) (engineInfo, bool) {
	for _, e := range es.data.Get().Engines {
		if e.ID == id {
			return e, true
		}
	}
	return engineInfo{}, false
}

func (es *engineState) orderedPeek() []engineInfo {
	all := es.data.Peek().Engines
	order := es.order.Peek()
	if len(order) == 0 {
		return all
	}
	byID := make(map[string]engineInfo, len(all))
	for _, e := range all {
		byID[e.ID] = e
	}
	out := make([]engineInfo, 0, len(all))
	seen := make(map[string]bool, len(all))
	for _, id := range order {
		if e, ok := byID[id]; ok && !seen[id] {
			out = append(out, e)
			seen[id] = true
		}
	}
	for _, e := range all {
		if !seen[e.ID] {
			out = append(out, e)
		}
	}
	return out
}

func (es *engineState) ordered() []engineInfo {
	all := es.data.Get().Engines
	order := es.order.Get()
	if len(order) == 0 {
		return all
	}
	byID := make(map[string]engineInfo, len(all))
	for _, e := range all {
		byID[e.ID] = e
	}
	out := make([]engineInfo, 0, len(all))
	seen := make(map[string]bool, len(all))
	for _, id := range order {
		if e, ok := byID[id]; ok && !seen[id] {
			out = append(out, e)
			seen[id] = true
		}
	}
	for _, e := range all {
		if !seen[e.ID] {
			out = append(out, e)
		}
	}
	return out
}

func (es *engineState) run(op string, args map[string]any, done func(errText string)) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var out map[string]any
		err := es.app.Client.Request(ctx, op, args, &out)
		es.app.Post(func() {
			if err != nil {
				msg := errorText(err)
				es.toast(msg)
				go es.load()
				if done != nil {
					done(msg)
				}
				return
			}
			go es.load()
			if done != nil {
				done("")
			}
		})
	}()
}

func (es *engineState) move(id string, delta int) {
	all := es.orderedPeek()
	ids := make([]string, 0, len(all))
	at := -1
	for i, e := range all {
		ids = append(ids, e.ID)
		if e.ID == id {
			at = i
		}
	}
	next := at + delta
	if at < 0 || next < 0 || next >= len(ids) {
		return
	}
	ids[at], ids[next] = ids[next], ids[at]
	es.order.Set(append([]string(nil), ids...))
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := es.app.Client.Request(ctx, "engine.setOrder", map[string]any{"ids": ids}, nil)
		es.app.Post(func() {
			if err != nil {
				es.toast(errorText(err))
				es.order.Set(nil)
			}
			go es.load()
		})
	}()
}

func (es *engineState) beginEdit(kind, id, name, text string) {
	es.editKind.Set(kind)
	es.editID.Set(id)
	es.editName.Set(name)
	es.editText.Set(text)
	es.editErr.Set("")
	es.editOpen.Set(true)
}

func (es *engineState) saveEdit() {
	kind := es.editKind.Peek()
	id := es.editID.Peek()
	text := strings.TrimSpace(es.editText.Peek())
	var op string
	var args map[string]any
	switch kind {
	case "name":
		op = "engine.rename"
		args = map[string]any{"id": id, "name": text}
	case "command":
		op = "engine.setCommand"
		args = map[string]any{"id": id, "command": text}
	case "profile":
		op = "engine.profile.save"
		args = map[string]any{"id": id, "name": text}
	default:
		es.editOpen.Set(false)
		return
	}
	es.editErr.Set("")
	es.run(op, args, func(errText string) {
		if errText == "" {
			es.editOpen.Set(false)
		} else {
			es.editErr.Set(errText)
		}
	})
}

func (es *engineState) runIntegrations(op string) {
	if es.integrationsBusy.Peek() {
		return
	}
	es.integrationsBusy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var out map[string]any
		err := es.app.Client.Request(ctx, op, nil, &out)
		es.app.Post(func() {
			es.integrationsBusy.Set(false)
			if err != nil {
				es.toast(errorText(err))
			}
			go es.load()
		})
	}()
}

func (es *engineState) installCommand(command string) {
	cmd := strings.TrimSpace(command)
	if cmd == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var scratch struct {
			TaskID string `json:"taskId"`
		}
		if err := es.app.Client.Request(ctx, "task.openScratch", nil, &scratch); err != nil {
			es.app.Post(func() { es.toast(errorText(err)) })
			return
		}
		if scratch.TaskID == "" {
			return
		}
		if err := es.app.Client.Request(ctx, "tab.new", map[string]any{
			"taskId": scratch.TaskID, "kind": "shell", "own": true, "type": cmd,
		}, nil); err != nil {
			es.app.Post(func() { es.toast(errorText(err)) })
			return
		}
		es.app.Post(func() { es.app.Select(scratch.TaskID) })
	}()
}

func (es *engineState) installSkill() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Error *string `json:"error"`
		}
		err := es.app.Client.Request(ctx, "skill.install", nil, &reply)
		es.app.Post(func() {
			if err != nil {
				es.toast(errorText(err))
				go es.load()
				return
			}
			if reply.Error != nil && *reply.Error != "" {
				es.toast(*reply.Error)
			} else {
				es.notify(i18n.Peek("settings.engines.skillInstalledToast"))
			}
			go es.load()
		})
	}()
}
