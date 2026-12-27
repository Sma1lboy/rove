package routines

import (
	"context"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) OpenCreate() { m.openCreate("new", nil) }

func (m *Model) openCreate(key string, preset func()) {
	m.keepForm()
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
	if preset != nil {
		preset()
	}
	m.restoreForm(key)
	m.ComposerOpen.Set(true)
	m.PreviewSchedule(m.FormSchedule.Peek())
}

func (m *Model) OpenEdit(auto Automation) {
	if auto.Script != nil {
		return
	}
	m.keepForm()
	m.repoTouched = false
	m.formAuto = auto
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
	m.restoreForm("edit:" + auto.ID)
	m.ComposerOpen.Set(true)
	if m.FormMode.Peek() == "schedule" {
		m.PreviewSchedule(m.FormSchedule.Peek())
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
	editID, key := m.ComposerEdit.Peek(), m.formKey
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
					m.FormErr.Set(m.writeFailed(fill("routines.createFailed", "error", kit.ErrorText(err)), err, m.Refresh))
				} else {
					m.dropForm(key)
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
	args := m.editArgs(editID, m.formAuto)
	editEngine := engineFieldsChanged(auto, m.FormInitEngine.Peek(), m.FormInitModel.Peek(), m.FormInitEffort.Peek(),
		m.FormEngine.Peek(), m.FormModel.Peek(), m.FormEffort.Peek())
	engArgs := map[string]any{"id": editID, "engine": m.FormEngine.Peek(), "model": m.FormModel.Peek(), "effort": m.FormEffort.Peek()}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var err error
		if len(args) > 1 {
			err = m.do(ctx, "routine.update", args, nil)
		}
		if err == nil && editEngine {
			err = m.do(ctx, "routine.setEngine", engArgs, nil)
		}
		m.post(func() {
			if err != nil {
				m.FormErr.Set(fill("routines.updateFailed", "name", auto.Name, "error", kit.ErrorText(err)))
			} else {
				m.dropForm(key)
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
