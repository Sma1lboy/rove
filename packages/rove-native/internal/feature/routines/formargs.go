package routines

import (
	"context"
	"strconv"
	"strings"
	"time"
	"unicode"
)

func validTabID(s string) bool {
	s = strings.TrimSpace(s)
	if !strings.HasPrefix(s, "tab-") || len(s) == len("tab-") {
		return false
	}
	for _, r := range s[len("tab-"):] {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '_' && r != '-' {
			return false
		}
	}
	return true
}

func eventArgs(kind, filter string) map[string]any {
	args := map[string]any{"event": kind}
	filter = strings.TrimSpace(filter)
	if filter == "" {
		return args
	}
	switch kind {
	case "ci_failed", "pr_review_requested":
		args["eventBranch"] = filter
	case "issue_opened":
		args["eventAction"] = filter
	case "webhook":
		if dot := strings.Index(filter, "."); dot > 0 && dot < len(filter)-1 {
			args["eventName"] = filter[:dot]
			args["eventAction"] = filter[dot+1:]
		} else {
			args["eventName"] = filter
		}
	default:
		args["eventName"] = filter
	}
	return args
}

func eventFilterFromTrigger(tr EventTrigger) string {
	if tr.Filter == nil {
		return ""
	}
	if tr.Filter.Event != "" {
		if tr.Filter.Action != "" {
			return tr.Filter.Event + "." + tr.Filter.Action
		}
		return tr.Filter.Event
	}
	if tr.Filter.Branch != "" {
		return tr.Filter.Branch
	}
	return tr.Filter.Action
}

func (m *Model) setScheduleFromPick() {
	kind := m.FormKind.Peek()
	var pick SchedulePick
	switch kind {
	case "interval":
		parts := strings.SplitN(m.FormInterval.Peek(), " ", 2)
		pick.Kind = "interval"
		pick.Unit = "hour"
		pick.Every = 2
		if len(parts) == 2 {
			if n, err := strconv.Atoi(parts[0]); err == nil {
				pick.Every = n
			}
			pick.Unit = parts[1]
		}
	case "monthly":
		pick.Kind = "monthly"
		pick.Day, _ = strconv.Atoi(m.FormDay.Peek())
		if pick.Day < 1 || pick.Day > 31 {
			pick.Day = 1
		}
		pick.Time = m.FormTime.Peek()
	case "weekly":
		pick.Kind = "weekly"
		pick.Days = maskDays(m.FormDays.Peek())
		if len(pick.Days) == 0 {
			pick.Days = []int{1}
		}
		pick.Time = m.FormTime.Peek()
	default:
		pick.Kind = kind
		pick.Time = m.FormTime.Peek()
	}
	m.SetSchedule(writeSchedule(pick))
}

func (m *Model) SetSchedule(schedule string) {
	m.FormSchedule.Set(schedule)
	m.PreviewSchedule(schedule)
}

func (m *Model) PreviewSchedule(schedule string) {
	if !cronShapeValid(schedule) {
		m.mu.Lock()
		m.previewSeq++
		seq := m.previewSeq
		m.mu.Unlock()
		_ = seq
		m.Preview.Set(PreviewReply{})
		m.PreviewErr.Set(i18nPeek("routines.cronInvalid"))
		return
	}
	m.mu.Lock()
	m.previewSeq++
	seq := m.previewSeq
	m.mu.Unlock()
	if !m.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply PreviewReply
		err := m.do(ctx, "routine.preview", map[string]any{"schedule": strings.Join(splitFields(schedule), " ")}, &reply)
		m.post(func() {
			m.mu.Lock()
			same := seq == m.previewSeq
			m.mu.Unlock()
			if !same {
				return
			}
			if err != nil {
				m.Preview.Set(PreviewReply{})
				m.PreviewErr.Set(i18nPeek("routines.cronInvalid"))
				return
			}
			m.PreviewErr.Set("")
			m.Preview.Set(reply)
		})
	}()
}

func previewRunsText(runs []string, zone string) string {
	if len(runs) == 0 {
		return ""
	}
	loc := time.Local
	if zone != "" {
		if z, err := time.LoadLocation(zone); err == nil {
			loc = z
		}
	}
	now := time.Now()
	parts := make([]string, 0, len(runs))
	for _, iso := range runs {
		t := parseISO(iso)
		if t.IsZero() {
			continue
		}
		parts = append(parts, weekdayDayClock(t.In(loc), needsYear(t, now)))
	}
	return strings.Join(parts, " · ")
}

func (m *Model) draftProblem() string {
	if strings.TrimSpace(m.FormName.Peek()) == "" {
		return "routines.missingName"
	}
	if strings.TrimSpace(m.FormPrompt.Peek()) == "" {
		return "routines.missingPrompt"
	}
	if m.ComposerEdit.Peek() == "" {
		if m.FormTargetTask.Peek() != "" && !validTabID(m.FormTargetTab.Peek()) {
			return "routines.missingTargetTab"
		}
	}
	if m.FormMode.Peek() == "event" {
		kind := m.FormEventKind.Peek()
		ok := false
		for _, k := range eventKinds {
			if k == kind {
				ok = true
			}
		}
		if !ok {
			return "routines.missingEvent"
		}
		return ""
	}
	if !cronShapeValid(m.FormSchedule.Peek()) {
		return "routines.missingSchedule"
	}
	return ""
}

func (m *Model) createArgs() map[string]any {
	args := map[string]any{
		"name":   strings.TrimSpace(m.FormName.Peek()),
		"prompt": strings.TrimSpace(m.FormPrompt.Peek()),
	}
	if repo := strings.TrimSpace(m.FormRepo.Peek()); repo != "" {
		args["repo"] = repo
	}
	if m.FormMode.Peek() == "event" {
		for k, v := range eventArgs(m.FormEventKind.Peek(), m.FormEventFilter.Peek()) {
			args[k] = v
		}
	} else {
		args["schedule"] = strings.Join(splitFields(m.FormSchedule.Peek()), " ")
	}
	if target := m.FormTargetTask.Peek(); target != "" {
		if m.targetMatchesRepo(target, m.FormRepo.Peek()) {
			args["targetTask"] = target
			args["targetTab"] = strings.TrimSpace(m.FormTargetTab.Peek())
		}
	}
	if eng := m.FormEngine.Peek(); eng != "" {
		args["engine"] = eng
		if model := m.FormModel.Peek(); model != "" {
			args["model"] = model
		}
		if effort := m.FormEffort.Peek(); effort != "" {
			args["effort"] = effort
		}
	}
	return args
}

func (m *Model) editArgs(id string, auto Automation) map[string]any {
	args := map[string]any{
		"id":     id,
		"name":   strings.TrimSpace(m.FormName.Peek()),
		"prompt": strings.TrimSpace(m.FormPrompt.Peek()),
	}
	if auto.Schedule != "" || m.FormMode.Peek() == "schedule" {
		next := strings.Join(splitFields(m.FormSchedule.Peek()), " ")
		if auto.Schedule != "" && next != strings.Join(splitFields(auto.Schedule), " ") {
			args["schedule"] = next
		}
	}
	if m.FormMode.Peek() == "event" && !(auto.TriggerMode() == "hybrid") {
		for k, v := range eventArgs(m.FormEventKind.Peek(), m.FormEventFilter.Peek()) {
			if k == "event" && v == autoFirstEventKind(auto) {
				continue
			}
			args[k] = v
		}
	}
	return args
}

func autoFirstEventKind(a Automation) string {
	if len(a.EventTriggers) > 0 {
		return a.EventTriggers[0].Kind
	}
	return ""
}

func engineChanged(auto Automation, engine, model, effort string) bool {
	if engine != auto.Vendor {
		return true
	}
	if model != auto.Model || effort != auto.ModelEffort {
		return true
	}
	return false
}

type EngineChoice struct {
	ID           string
	Name         string
	Models       []EngineModel
	EffortLevels []string
}

func (m *Model) engineChoices() []EngineChoice {
	var out []EngineChoice
	for _, e := range m.Engines.Peek() {
		if e.ID == "" {
			continue
		}
		out = append(out, EngineChoice{ID: e.ID, Name: e.Name, Models: e.Models, EffortLevels: e.EffortLevels})
	}
	return out
}

func (m *Model) targetMatchesRepo(taskID, repo string) bool {
	if repo == "" {
		return false
	}
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == taskID && !t.Deleting {
			return t.Repo == repo
		}
	}
	return false
}

func (m *Model) ensureTarget() {
	if m.FormRepo.Peek() == "" && m.FormTargetTask.Peek() != "" {
		m.FormTargetTask.Set("")
	}
}
