package routines

import (
	"context"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) OpenEnginePicker(auto Automation) {
	m.OpenEngineChoice(auto, 0)
}

func (m *Model) OpenEngineChoice(auto Automation, index int) {
	choices := m.choicesFor(auto)
	initial := ""
	model := ""
	if index < len(choices) {
		initial = choices[index].vendor
		model = choices[index].model
	} else {
		used := map[string]bool{}
		for _, c := range choices {
			used[c.vendor] = true
		}
		for _, e := range m.Engines.Peek() {
			if !used[e.ID] {
				initial = e.ID
				break
			}
		}
		if initial == "" {
			for _, e := range m.Engines.Peek() {
				initial = e.ID
				break
			}
		}
	}
	if initial == "" {
		initial = m.defaultVendorFor(auto)
	}
	if initial == "" {
		for _, e := range m.Engines.Peek() {
			initial = e.ID
			break
		}
	}
	m.PickIndex.Set(index)
	m.PickEngine.Set(initial)
	m.PickModel.Set(model)
	m.PickEffort.Set("")
	if index == 0 {
		m.PickEffort.Set(auto.ModelEffort)
	}
	m.PickErr.Set("")
	m.EnginePickOpen.Set(true)
}

func (m *Model) MoveEngineChoice(auto Automation, from, to int) {
	choices := m.choicesFor(auto)
	if from <= 0 || from >= len(choices) || to < 1 || to >= len(choices) || from == to {
		return
	}
	next := append([]engineChoice(nil), choices...)
	row := next[from]
	next = append(next[:from], next[from+1:]...)
	next = append(next[:to], append([]engineChoice{row}, next[to:]...)...)
	m.saveEngineChoices(auto, next, auto.ModelEffort)
}

func (m *Model) RemoveEngineChoice(auto Automation, index int) {
	if index <= 0 {
		return
	}
	choices := m.choicesFor(auto)
	if index >= len(choices) {
		return
	}
	next := append(append([]engineChoice(nil), choices[:index]...), choices[index+1:]...)
	m.saveEngineChoices(auto, next, auto.ModelEffort)
}

func (m *Model) saveEngineChoices(auto Automation, choices []engineChoice, effort string) {
	if len(choices) == 0 {
		return
	}
	id := auto.ID
	key := "engine:" + id
	if !m.claim(key) {
		return
	}
	primary := choices[0]
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		args := map[string]any{
			"id": id, "engine": primary.vendor, "model": primary.model, "effort": effort,
			"engineFallback": encodeEngineFallback(choices),
		}
		err := m.do(ctx, "routine.setEngine", args, nil)
		m.post(func() {
			if err != nil {
				m.Notice.Set(fill("routines.engineFailed", "error", kit.ErrorText(err)))
			} else {
				m.Notice.Set("")
				m.Refresh()
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func (m *Model) SaveEngineFromPicker() {
	id := m.Selected.Peek()
	if id == "" {
		return
	}
	engine := m.PickEngine.Peek()
	if engine == "" {
		m.PickErr.Set(i18n.Peek("routines.missingEngine"))
		return
	}
	key := "engine:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	model, effort := m.PickModel.Peek(), m.PickEffort.Peek()
	index := m.PickIndex.Peek()
	choices := m.choicesFor(auto)
	if index <= 0 {
		if len(choices) == 0 {
			choices = []engineChoice{{vendor: engine, model: model}}
		} else {
			choices[0] = engineChoice{vendor: engine, model: model}
		}
	} else {
		pick := engineChoice{vendor: engine, model: model}
		if index < len(choices) {
			choices[index] = pick
		} else {
			choices = append(choices, pick)
		}
		effort = auto.ModelEffort
	}
	primary := choices[0]
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.setEngine", map[string]any{
			"id": id, "engine": primary.vendor, "model": primary.model, "effort": effort,
			"engineFallback": encodeEngineFallback(choices),
		}, nil)
		m.post(func() {
			if err != nil {
				m.PickErr.Set(fill("routines.engineFailed", "error", kit.ErrorText(err)))
			} else {
				m.EnginePickOpen.Set(false)
				m.PickErr.Set("")
				m.Notice.Set(fill("routines.engineChanged", "name", auto.Name, "engine", m.engineName(primary.vendor)))
				m.Refresh()
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}
