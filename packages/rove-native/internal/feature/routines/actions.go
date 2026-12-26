package routines

import (
	"context"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) replaceAutomation(id string, fn func(*Automation)) {
	m.List.Update(func(rep RoutinesReply) RoutinesReply {
		next := rep
		next.Automations = append([]Automation(nil), rep.Automations...)
		for i := range next.Automations {
			if next.Automations[i].ID == id {
				fn(&next.Automations[i])
				break
			}
		}
		return next
	})
}

func (m *Model) defaultVendorFor(a Automation) string {
	rep := m.List.Peek()
	if a.Repo != "" {
		if rep.DefaultTaskVendor != "" {
			return rep.DefaultTaskVendor
		}
		return rep.EngineFallback
	}
	if rep.DirectoryVendor != "" {
		return rep.DirectoryVendor
	}
	return rep.EngineFallback
}

func (m *Model) ToggleEnabled(id string) {
	key := "toggle:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	next := !auto.Enabled
	m.replaceAutomation(id, func(a *Automation) { a.Enabled = next })
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.setEnabled", map[string]any{"id": id, "enabled": next}, nil)
		m.post(func() {
			if err != nil {
				m.replaceAutomation(id, func(a *Automation) {
					if a.Enabled == next {
						a.Enabled = auto.Enabled
					}
				})
				msgKey := "routines.enableFailed"
				if auto.Enabled {
					msgKey = "routines.disableFailed"
				}
				msg := fill(msgKey, "name", auto.Name, "error", kit.ErrorText(err))
				m.Notice.Set(msg)
				kit.Toast(m.ctx, "error", msg)
			} else {
				m.Notice.Set("")
				m.Refresh()
				if m.Selected.Peek() == id {
					m.RefreshRuns(id)
				}
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func (m *Model) RunNow(id string) {
	key := "run:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	m.Notice.Set(fill("routines.running", "name", auto.Name))
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Status string `json:"status"`
		}
		err := m.do(ctx, "routine.runNow", map[string]any{"id": id}, &reply)
		m.post(func() {
			if err != nil {
				m.Notice.Set("")
				kit.Toast(m.ctx, "error", fill("routines.runFailed", "name", auto.Name, "error", kit.ErrorText(err)))
			} else {
				status := reply.Status
				if status == "" {
					status = "dispatched"
				}
				m.Notice.Set(fill("routines.ranWith", "name", auto.Name, "status", statusLabel(status)))
				m.Refresh()
				if m.Selected.Peek() == id {
					m.RefreshRuns(id)
				}
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func statusLabel(status string) string {
	return i18n.Peek("routines.status." + status)
}

func (m *Model) RequestDelete() {
	id := m.Selected.Peek()
	if id == "" {
		return
	}
	m.DeleteOpen.Set(true)
}

func (m *Model) DeleteCurrent() {
	id := m.Selected.Peek()
	if id == "" {
		return
	}
	key := "delete:" + id
	if !m.claim(key) {
		return
	}
	auto, ok := m.routineByID(id)
	if !ok {
		m.release(key)
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.delete", map[string]any{"id": id}, nil)
		m.post(func() {
			m.DeleteOpen.Set(false)
			if err != nil {
				kit.Toast(m.ctx, "error", fill("routines.deleteFailed", "name", auto.Name, "error", kit.ErrorText(err)))
			} else {
				m.Selected.Set("")
				m.Notice.Set("")
				m.Runs.Set(nil)
				m.RunsFor.Set("")
				m.RunsLoaded.Set(false)
				m.Refresh()
			}
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func (m *Model) OpenRun(taskID, tabID string) {
	if taskID == "" {
		return
	}
	live := false
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == taskID && !t.Deleting {
			live = true
			break
		}
	}
	if !live {
		m.Notice.Set(i18n.Peek("routines.removedTask"))
		return
	}
	m.app.Page.Set("")
	m.app.Selected.Set(taskID)
}

func (m *Model) OpenCreate() {
	m.FetchRepos()
	m.repoTouched = false
	m.ComposerEdit.Set("")
	m.FormErr.Set("")
	m.FormName.Set("")
	m.FormPrompt.Set("")
	m.FormTargetTask.Set("")
	m.FormTargetTab.Set("tab-1")
	m.FormMode.Set("schedule")
	m.FormKind.Set("weekdays")
	m.FormTime.Set("09:00")
	m.FormDays.Set(weekdayMask(1, 2, 3, 4, 5))
	m.FormDay.Set("1")
	m.FormInterval.Set("2 hour")
	m.FormSchedule.Set(writeSchedule(SchedulePick{Kind: "weekdays", Time: "09:00"}))
	m.FormEventKind.Set("ci_failed")
	m.FormEventFilter.Set("")
	m.FormEngine.Set("")
	m.FormModel.Set("")
	m.FormEffort.Set("")
	m.FormInitEngine.Set("")
	m.FormInitModel.Set("")
	m.FormInitEffort.Set("")
	m.Preview.Set(PreviewReply{})
	m.PreviewErr.Set("")
	repo := ""
	if repos := m.Repos.Peek(); len(repos) > 0 {
		repo = repos[0]
	}
	m.FormRepo.Set(repo)
	m.ComposerOpen.Set(true)
	m.PreviewSchedule(m.FormSchedule.Peek())
}

func (m *Model) OpenEdit(auto Automation) {
	if auto.Script != nil {
		return
	}
	m.ComposerEdit.Set(auto.ID)
	m.FormErr.Set("")
	m.FormName.Set(auto.Name)
	m.FormPrompt.Set(auto.Prompt)
	m.FormRepo.Set(auto.Repo)
	m.FormTargetTask.Set("")
	m.FormTargetTab.Set("tab-1")
	m.FormEngine.Set(auto.Vendor)
	m.FormModel.Set(auto.Model)
	m.FormEffort.Set(auto.ModelEffort)
	m.FormInitEngine.Set(auto.Vendor)
	m.FormInitModel.Set(auto.Model)
	m.FormInitEffort.Set(auto.ModelEffort)
	m.Preview.Set(PreviewReply{})
	m.PreviewErr.Set("")
	if auto.Schedule != "" {
		m.FormMode.Set("schedule")
		if pick := readSchedule(auto.Schedule); pick != nil {
			m.FormKind.Set(pick.Kind)
			if pick.Kind == "interval" {
				unit := pick.Unit
				if unit == "" {
					unit = "hour"
				}
				every := pick.Every
				if every < 1 {
					every = 1
				}
				m.FormInterval.Set(strings.TrimSpace(strings.Join([]string{itoa(every), unit}, " ")))
			} else {
				m.FormTime.Set(pick.Time)
				if pick.Kind == "weekly" {
					m.FormDays.Set(weekdayMask(pick.Days...))
				}
				if pick.Kind == "monthly" {
					m.FormDay.Set(itoa(pick.Day))
				}
			}
		} else {
			m.FormKind.Set("custom")
		}
		m.FormSchedule.Set(auto.Schedule)
	} else {
		m.FormMode.Set("event")
		kind := "webhook"
		filter := ""
		if len(auto.EventTriggers) > 0 {
			kind = auto.EventTriggers[0].Kind
			filter = eventFilterFromTrigger(auto.EventTriggers[0])
		}
		m.FormEventKind.Set(kind)
		m.FormEventFilter.Set(filter)
		m.FormKind.Set("custom")
	}
	m.ComposerOpen.Set(true)
	if m.FormMode.Peek() == "schedule" {
		m.PreviewSchedule(auto.Schedule)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [20]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

func (m *Model) CloseComposer() {
	m.ComposerOpen.Set(false)
	m.FormErr.Set("")
}

func (m *Model) SubmitComposer() {
	if !m.claim("composer") {
		return
	}
	if problem := m.draftProblem(); problem != "" {
		m.release("composer")
		m.FormErr.Set(i18n.Peek(problem))
		return
	}
	editID := m.ComposerEdit.Peek()
	m.FormErr.Set("")
	m.setBusy("composer", true)
	if editID == "" {
		args := m.createArgs()
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			var reply struct {
				Automation *Automation `json:"automation"`
				ID         string      `json:"id"`
			}
			err := m.do(ctx, "routine.create", args, &reply)
			m.post(func() {
				if err != nil {
					m.FormErr.Set(fill("routines.createFailed", "error", kit.ErrorText(err)))
				} else {
					m.ComposerOpen.Set(false)
					m.FormErr.Set("")
					newID := reply.ID
					if reply.Automation != nil && reply.Automation.ID != "" {
						newID = reply.Automation.ID
					}
					if newID != "" {
						m.Selected.Set(newID)
						m.Notice.Set("")
					}
					m.Refresh()
					if newID != "" {
						m.RefreshRuns(newID)
					}
				}
				m.setBusy("composer", false)
				m.release("composer")
			})
		}()
		return
	}
	auto, ok := m.routineByID(editID)
	if !ok {
		m.setBusy("composer", false)
		m.release("composer")
		return
	}
	args := m.editArgs(editID, auto)
	editEngine := engineFieldsChanged(auto, m.FormInitEngine.Peek(), m.FormInitModel.Peek(), m.FormInitEffort.Peek(),
		m.FormEngine.Peek(), m.FormModel.Peek(), m.FormEffort.Peek())
	engArgs := map[string]any{"id": editID, "engine": m.FormEngine.Peek(), "model": m.FormModel.Peek(), "effort": m.FormEffort.Peek()}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := m.do(ctx, "routine.update", args, nil)
		if err == nil && editEngine {
			err = m.do(ctx, "routine.setEngine", engArgs, nil)
		}
		m.post(func() {
			if err != nil {
				m.FormErr.Set(fill("routines.updateFailed", "name", auto.Name, "error", kit.ErrorText(err)))
			} else {
				m.ComposerOpen.Set(false)
				m.FormErr.Set("")
				m.Refresh()
				if m.Selected.Peek() == editID {
					m.RefreshRuns(editID)
				}
			}
			m.setBusy("composer", false)
			m.release("composer")
		})
	}()
}

func engineFieldsChanged(auto Automation, initEngine, initModel, initEffort, engine, model, effort string) bool {
	if engine != initEngine || model != initModel || effort != initEffort {
		if engine == "" {
			return false
		}
		return true
	}
	return false
}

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
