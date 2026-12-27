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

func (m *Model) engineHasModel(engineID, modelID string) bool {
	if engineID == "" || modelID == "" {
		return true
	}
	e, ok := m.engineByID(engineID)
	if !ok {
		return true
	}
	for _, mo := range e.Models {
		if mo.ID == modelID {
			return true
		}
	}
	return false
}

func (m *Model) engineHasEffort(engineID, effort string) bool {
	if engineID == "" || effort == "" {
		return true
	}
	e, ok := m.engineByID(engineID)
	if !ok {
		return true
	}
	for _, lv := range e.EffortLevels {
		if lv == effort {
			return true
		}
	}
	return false
}

func (m *Model) modelLabel(engineID, modelID string) string {
	if e, ok := m.engineByID(engineID); ok {
		for _, mo := range e.Models {
			if mo.ID == modelID && mo.Label != "" {
				return mo.Label
			}
		}
	}
	return modelID
}

func enginePickers(app *state.App, m *Model, engineSig, modelSig, effortSig *ui.Signal[string], prefix string, allowDefault bool) {
	engs := m.engines()
	engOpts := []string{}
	if allowDefault {
		engOpts = append(engOpts, "")
	}
	for _, e := range engs {
		engOpts = append(engOpts, e.ID)
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Align(s.End)).Children(func() {
		ui.Column().Style(s.Gap(4)).Children(func() {
			sel := ui.SelectNamed(engineSig, engOpts, func(v string) string {
				if v == "" {
					return i18n.T("routines.engineChipDefault")
				}
				return m.engineName(v)
			})
			sel.Style(s.Height(28)).Key(prefix + "-engine").
				Label(func() string { return i18n.T("routines.engineField") })
		})
		eng := engineSig.Peek()
		if eng == "" {
			return
		}
		if e, ok := m.engineByID(eng); ok && len(e.Models) > 0 {
			opts := []string{""}
			for _, mo := range e.Models {
				opts = append(opts, mo.ID)
			}
			ui.Column().Style(s.Gap(4)).Children(func() {
				sel := ui.SelectNamed(modelSig, opts, func(v string) string {
					if v == "" {
						return i18n.T("routines.engineModelDefault")
					}
					return m.modelLabel(eng, v)
				})
				sel.Style(s.Height(28)).Key(prefix + "-model").
					Label(func() string { return i18n.T("routines.modelField") })
			})
		}
		if e, ok := m.engineByID(eng); ok && len(e.EffortLevels) > 0 {
			opts := append([]string{""}, e.EffortLevels...)
			ui.Column().Style(s.Gap(4)).Children(func() {
				sel := ui.SelectNamed(effortSig, opts, func(v string) string {
					if v == "" {
						return i18n.T("routines.engineModelDefault")
					}
					return v
				})
				sel.Style(s.Height(28)).Key(prefix + "-effort").
					Label(func() string { return i18n.T("routines.effortField") })
			})
		}
	})
}

func engineDialog(app *state.App, m *Model) {
	ui.Dialog(m.EnginePickOpen, func(panel ui.Element) {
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
		ui.Dynamic(func() {
			_ = m.Engines.Get()
			_ = m.PickEngine.Get()
			_ = m.PickModel.Get()
			_ = m.PickEffort.Get()
			enginePickers(app, m, m.PickEngine, m.PickModel, m.PickEffort, "routines-pick", false)
		})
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
