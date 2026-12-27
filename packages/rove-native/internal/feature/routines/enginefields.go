package routines

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

func (m *Model) engines() []Engine {
	return m.Engines.Peek()
}

func (m *Model) engineByID(id string) (Engine, bool) {
	for _, e := range m.Engines.Peek() {
		if e.ID == id {
			return e, true
		}
	}
	return Engine{}, false
}

func (m *Model) modelLabel(engineID, modelID string) string {
	e, _ := m.engineByID(engineID)
	return kit.ModelLabel(engineID, modelID, e.Models)
}

func (m *Model) engineOptions() []kit.EngineOption {
	var out []kit.EngineOption
	for _, e := range m.Engines.Get() {
		out = append(out, kit.EngineOption{
			ID: e.ID, Name: m.engineName(e.ID), Icon: e.mark, Models: e.Models, Efforts: e.EffortLevels,
			NoModel: e.AcceptsModel != nil && !*e.AcceptsModel,
		})
	}
	return out
}

func enginePicker(app *state.App, m *Model, engine, model, effort *ui.Signal[string], key, fallback string) {
	chip := kit.EngineMenu(app, kit.EngineMenuProps{
		Key: key, Engines: m.engineOptions, Default: fallback,
		Value: func() kit.EnginePick {
			return kit.EnginePick{Engine: engine.Get(), Model: model.Get(), Effort: effort.Get()}
		},
		OnPick: func(p kit.EnginePick) {
			engine.Set(p.Engine)
			model.Set(p.Model)
			effort.Set(p.Effort)
		},
	})
	chip.Style(s.AlignSelf(s.Start))
}

func engineDialog(app *state.App, m *Model) {
	kit.Dialog(m.EnginePickOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("routines.changeEngineTitle") })
		panel.Style(
			s.Width(480), s.MaxWidth(s.Percent(94)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("routines.changeEngineTitle") }).Style(
				s.FontSize(kit.Type(app).Display), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.CloseButton(app, "routines-pick-close", func() { m.EnginePickOpen.Set(false) })
		})
		enginePicker(app, m, m.PickEngine, m.PickModel, m.PickEffort, "routines-pick-engine", "")
		ui.Dynamic(func() {
			if e := m.PickErr.Get(); e != "" {
				errorLine(app, e)
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(10), s.Align(s.Center)).Children(func() {
			kit.Link(app, "routines-pick-cancel", kit.Fixed(i18n.Peek("routines.cancel")), func() { m.EnginePickOpen.Set(false) }, kit.Muted)
			kit.Button(app, kit.ButtonProps{Key: "routines-pick-save", Label: func() string { return i18n.T("routines.save") }, Tone: kit.Primary, Disabled: func() bool {
				return m.BusyKey("engine:"+m.Selected.Get()) || m.PickEngine.Get() == ""
			}, OnClick: m.SaveEngineFromPicker})
		})
	})
}
