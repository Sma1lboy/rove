package kanban

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type EngineRow struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Enabled      *bool    `json:"enabled"`
	Installed    *bool    `json:"installed"`
	AcceptsModel *bool    `json:"acceptsModel"`
	EffortLevels []string `json:"effortLevels"`
	Models       []struct {
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"models"`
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

func (r EngineRow) label() string {
	if r.Name != "" {
		return r.Name
	}
	return r.ID
}

func (r EngineRow) modelLabel(id string) string {
	for _, m := range r.Models {
		if m.ID == id && m.Label != "" {
			return m.Label
		}
	}
	return id
}

func (m *Model) engineLabel(id string) string {
	row, ok := m.engineRow(id)
	if !ok {
		return i18n.Peek("kanban.engineDefault")
	}
	pins := m.pinsFor(id)
	parts := []string{row.label()}
	if pins.Model != "" {
		parts = append(parts, row.modelLabel(pins.Model))
	}
	if pins.Effort != "" {
		parts = append(parts, pins.Effort)
	}
	return strings.Join(parts, " · ")
}

func (m *Model) engineMenu(menu *ui.Menu) {
	chosen := m.FormEngine.Peek()
	for _, e := range m.Engines.Peek() {
		menu.Item(e.label()).Checked(e.ID == chosen).OnClick(func() {
			m.FormEngine.Set(e.ID)
			m.ClearComposerErr()
		})
	}
	row, ok := m.engineRow(chosen)
	if !ok {
		return
	}
	pins := m.pinsFor(chosen)
	plain := i18n.Peek("kanban.pick.default")
	models := len(row.Models) > 0 && (row.AcceptsModel == nil || *row.AcceptsModel)
	if models || len(row.EffortLevels) > 0 {
		menu.Separator()
	}
	if models {
		menu.Submenu(i18n.Peek("kanban.pick.model"), func(sub *ui.Menu) {
			item := func(id, label string) {
				sub.Item(label).Checked(pins.Model == id).OnClick(func() { m.pick(chosen, enginePins{Model: id, Effort: pins.Effort}) })
			}
			item("", plain)
			for _, model := range row.Models {
				item(model.ID, row.modelLabel(model.ID))
			}
		})
	}
	if len(row.EffortLevels) > 0 {
		menu.Submenu(i18n.Peek("kanban.pick.effort"), func(sub *ui.Menu) {
			for _, level := range append([]string{""}, row.EffortLevels...) {
				label := level
				if label == "" {
					label = plain
				}
				sub.Item(label).Checked(pins.Effort == level).OnClick(func() { m.pick(chosen, enginePins{Model: pins.Model, Effort: level}) })
			}
		})
	}
}
