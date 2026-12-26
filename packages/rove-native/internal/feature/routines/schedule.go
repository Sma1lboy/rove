package routines

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

var eventKinds = []string{"ci_failed", "pr_review_requested", "issue_opened", "webhook", "local"}

var intervalChoices = []string{
	"5 minute", "10 minute", "15 minute", "30 minute",
	"1 hour", "2 hour", "3 hour", "4 hour", "6 hour", "8 hour", "12 hour",
}

var dowCodes = []string{"MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"}

type SchedulePick struct {
	Kind  string
	Unit  string
	Every int
	Days  []int
	Day   int
	Time  string
}

func weekdayMask(days ...int) int {
	mask := 0
	for _, d := range days {
		mask |= 1 << d
	}
	return mask
}

func maskDays(mask int) []int {
	out := []int{}
	for _, d := range []int{1, 2, 3, 4, 5, 6, 0} {
		if mask&(1<<d) != 0 {
			out = append(out, d)
		}
	}
	return out
}

func dowCode(day int) string {
	idx := (day + 6) % 7
	if idx < 0 || idx >= len(dowCodes) {
		return "MON"
	}
	return dowCodes[idx]
}

func dayFromCode(code string) (int, bool) {
	code = strings.ToUpper(strings.TrimSpace(code))
	switch code {
	case "SUN", "0", "7":
		return 0, true
	case "MON", "1":
		return 1, true
	case "TUE", "2":
		return 2, true
	case "WED", "3":
		return 3, true
	case "THU", "4":
		return 4, true
	case "FRI", "5":
		return 5, true
	case "SAT", "6":
		return 6, true
	}
	return 0, false
}

func mondayFirst(days []int) []int {
	out := append([]int(nil), days...)
	sort.Slice(out, func(i, j int) bool {
		return (out[i]+6)%7 < (out[j]+6)%7
	})
	return out
}

func writeSchedule(p SchedulePick) string {
	if p.Kind == "interval" {
		step := "*"
		if p.Every > 1 {
			step = fmt.Sprintf("*/%d", p.Every)
		}
		if p.Unit == "minute" {
			return step + " * * * *"
		}
		return "0 " + step + " * * *"
	}
	hour, minute := 0, 0
	if parts := strings.Split(strings.TrimSpace(p.Time), ":"); len(parts) == 2 {
		hour, _ = strconv.Atoi(parts[0])
		minute, _ = strconv.Atoi(parts[1])
	}
	at := fmt.Sprintf("%d %d", minute, hour)
	if p.Kind == "monthly" {
		return fmt.Sprintf("%s %d * *", at, p.Day)
	}
	days := "*"
	switch p.Kind {
	case "weekdays":
		days = "MON-FRI"
	case "weekly":
		codes := make([]string, 0, len(p.Days))
		for _, d := range mondayFirst(p.Days) {
			codes = append(codes, dowCode(d))
		}
		days = strings.Join(codes, ",")
	}
	return fmt.Sprintf("%s * * %s", at, days)
}

func splitFields(expr string) []string {
	return strings.Fields(strings.TrimSpace(expr))
}

func isIntField(s string, lo, hi int) (int, bool) {
	n, err := strconv.Atoi(s)
	if err != nil || n < lo || n > hi {
		return 0, false
	}
	return n, true
}

func readSchedule(expr string) *SchedulePick {
	f := splitFields(expr)
	if len(f) != 5 || f[3] != "*" {
		return nil
	}
	minF, hourF, domF, dowF := f[0], f[1], f[2], f[4]
	if hourF == "*" {
		if minF == "*" || strings.HasPrefix(minF, "*/") {
			every := 1
			if strings.HasPrefix(minF, "*/") {
				n, ok := isIntField(strings.TrimPrefix(minF, "*/"), 2, 59)
				if !ok || 60%n != 0 {
					return nil
				}
				every = n
			}
			if domF != "*" || dowF != "*" {
				return nil
			}
			return &SchedulePick{Kind: "interval", Unit: "minute", Every: every}
		}
		return nil
	}
	if strings.HasPrefix(hourF, "*/") {
		n, ok := isIntField(strings.TrimPrefix(hourF, "*/"), 2, 23)
		if !ok || 24%n != 0 || minF != "0" || domF != "*" || dowF != "*" {
			return nil
		}
		return &SchedulePick{Kind: "interval", Unit: "hour", Every: n}
	}
	minute, ok1 := isIntField(minF, 0, 59)
	hour, ok2 := isIntField(hourF, 0, 23)
	if !ok1 || !ok2 {
		return nil
	}
	at := fmt.Sprintf("%02d:%02d", hour, minute)
	if domF == "*" && dowF == "*" {
		return &SchedulePick{Kind: "daily", Time: at}
	}
	if domF == "*" && strings.EqualFold(dowF, "MON-FRI") {
		return &SchedulePick{Kind: "weekdays", Time: at}
	}
	if day, ok := isIntField(domF, 1, 31); ok && dowF == "*" {
		return &SchedulePick{Kind: "monthly", Day: day, Time: at}
	}
	if domF == "*" && !strings.ContainsAny(dowF, "*-") {
		var days []int
		for _, part := range strings.Split(dowF, ",") {
			d, ok := dayFromCode(part)
			if !ok {
				return nil
			}
			days = append(days, d)
		}
		if len(days) == 0 {
			return nil
		}
		return &SchedulePick{Kind: "weekly", Days: mondayFirst(days), Time: at}
	}
	if domF == "*" && strings.Contains(dowF, "-") {
		parts := strings.Split(dowF, "-")
		if len(parts) == 2 {
			a, okA := dayFromCode(parts[0])
			b, okB := dayFromCode(parts[1])
			if okA && okB && a == 1 && b == 5 {
				return &SchedulePick{Kind: "weekdays", Time: at}
			}
		}
	}
	return nil
}

func describeSchedule(expr string) string {
	p := readSchedule(expr)
	if p == nil {
		return ""
	}
	switch p.Kind {
	case "interval":
		if p.Unit == "minute" {
			if p.Every <= 1 {
				return i18nPeek("routines.schedule.everyMinute")
			}
			return fill("routines.schedule.everyMinutes", "n", strconv.Itoa(p.Every))
		}
		if p.Every <= 1 {
			return i18nPeek("routines.everyHour")
		}
		return fill("routines.schedule.everyHours", "n", strconv.Itoa(p.Every))
	case "monthly":
		return fill("routines.schedule.monthly", "day", strconv.Itoa(p.Day), "at", p.Time)
	case "daily":
		return fill("routines.schedule.daily", "at", p.Time)
	case "weekdays":
		return fill("routines.schedule.weekdays", "at", p.Time)
	case "weekly":
		days := mondayFirst(p.Days)
		if len(days) == 7 {
			return fill("routines.schedule.daily", "at", p.Time)
		}
		if len(days) == 2 && days[0] == 6 && days[1] == 0 {
			return fill("routines.schedule.weekends", "at", p.Time)
		}
		names := make([]string, 0, len(days))
		for _, d := range days {
			names = append(names, i18nPeek("routines.dow."+dowCode(d)))
		}
		return fill("routines.schedule.onWeekday", "weekday", strings.Join(names, i18nPeek("routines.dowAnd")), "at", p.Time)
	}
	return ""
}

func i18nPeek(key string) string {
	return fill(key)
}

func cronShapeValid(expr string) bool {
	f := splitFields(expr)
	if len(f) != 5 || len(expr) > 120 {
		return false
	}
	for _, field := range f {
		if field == "" {
			return false
		}
		for _, r := range field {
			if unicode.IsDigit(r) || unicode.IsLetter(r) {
				continue
			}
			if strings.ContainsRune("*/,-?#", r) {
				continue
			}
			return false
		}
	}
	return true
}

func intervalLabel(id string) string {
	parts := strings.SplitN(id, " ", 2)
	if len(parts) != 2 {
		return id
	}
	n, _ := strconv.Atoi(parts[0])
	if n == 1 && parts[1] == "hour" {
		return i18nPeek("routines.everyHour")
	}
	if parts[1] == "minute" {
		return fill("routines.everyMinuteN", "n", parts[0])
	}
	return fill("routines.everyHourN", "n", parts[0])
}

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
