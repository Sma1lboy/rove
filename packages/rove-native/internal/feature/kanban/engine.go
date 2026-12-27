package kanban

import (
	"encoding/json"
	s "github.com/egoist/mygo/style"
	"maps"
	"os"
	"path/filepath"
	"slices"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type EngineRow struct {
	ID           string               `json:"id"`
	Name         string               `json:"name"`
	Enabled      *bool                `json:"enabled"`
	Installed    *bool                `json:"installed"`
	AcceptsModel *bool                `json:"acceptsModel"`
	EffortLevels []string             `json:"effortLevels"`
	Models       []kit.EngineModel    `json:"models"`
	Icon         *icons.RawEngineIcon `json:"icon"`
	mark         icons.EngineIcon
}

type EngineList struct {
	Engines   []EngineRow `json:"engines"`
	Preferred string      `json:"preferred"`
}

type enginePins struct {
	Model  string `json:"model,omitempty"`
	Effort string `json:"effort,omitempty"`
}

func (p enginePins) apply(args map[string]any) {
	if p.Model != "" {
		args["model"] = p.Model
	}
	if p.Effort != "" {
		args["effort"] = p.Effort
	}
}

func engineSetsPath(app *state.App) string {
	if app.StateDir == "" {
		return ""
	}
	return filepath.Join(app.StateDir, "kanban-engine-sets.json")
}

func readEngineSets(app *state.App) map[string]enginePins {
	saved := map[string]enginePins{}
	if data, err := os.ReadFile(engineSetsPath(app)); err == nil {
		if json.Unmarshal(data, &saved) != nil || saved == nil {
			saved = map[string]enginePins{}
		}
	}
	return saved
}

func (m *Model) rememberPins(engine string, pins enginePins) {
	if engine == "" {
		return
	}
	if pins == (enginePins{}) {
		delete(m.saved, engine)
	} else {
		m.saved[engine] = pins
	}
	path := engineSetsPath(m.app)
	data, err := json.Marshal(m.saved)
	if path == "" || err != nil {
		return
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		kit.ToastError(m.ctx, err)
	}
}

func (m *Model) engineRow(id string) (EngineRow, bool) {
	for _, e := range m.Engines.Peek() {
		if e.ID == id {
			return e, true
		}
	}
	return EngineRow{}, false
}

func (m *Model) pinsFor(id string) enginePins {
	pins, ok := m.Picked.Peek()[id]
	if !ok {
		pins = m.saved[id]
	}
	row, known := m.engineRow(id)
	if known && row.AcceptsModel != nil && !*row.AcceptsModel {
		pins.Model = ""
	}
	if !slices.Contains(row.EffortLevels, pins.Effort) {
		pins.Effort = ""
	}
	return pins
}

func (m *Model) pick(id string, pins enginePins) {
	next := maps.Clone(m.Picked.Peek())
	if next == nil {
		next = map[string]enginePins{}
	}
	next[id] = pins
	m.Picked.Set(next)
	m.ClearComposerErr()
}

func (m *Model) defaultEngine() string {
	if p := m.Preferred.Peek(); p != "" {
		return p
	}
	if es := m.Engines.Peek(); len(es) > 0 {
		return es[0].ID
	}
	return ""
}

func (m *Model) engineOptions() []kit.EngineOption {
	var out []kit.EngineOption
	for _, e := range m.Engines.Get() {
		name := e.Name
		if name == "" {
			name = e.ID
		}
		out = append(out, kit.EngineOption{
			ID: e.ID, Name: name, Icon: e.mark, Models: e.Models, Efforts: e.EffortLevels,
			NoModel: e.AcceptsModel != nil && !*e.AcceptsModel,
		})
	}
	return out
}

func (m *Model) enginePicker(app *state.App) {
	chip := kit.EngineMenu(app, kit.EngineMenuProps{
		Key: "kanban-form-engine", Engines: m.engineOptions,
		Value: func() kit.EnginePick {
			id := m.FormEngine.Get()
			m.Picked.Get()
			pins := m.pinsFor(id)
			return kit.EnginePick{Engine: id, Model: pins.Model, Effort: pins.Effort}
		},
		Remembered: func(id string) (string, string) {
			pins := m.pinsFor(id)
			return pins.Model, pins.Effort
		},
		OnPick: func(p kit.EnginePick) {
			m.FormEngine.Set(p.Engine)
			m.pick(p.Engine, enginePins{Model: p.Model, Effort: p.Effort})
		},
	})
	chip.Style(s.AlignSelf(s.Start))
}
