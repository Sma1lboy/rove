package routines

import (
	"sort"
	"strings"
)

func RoutineNeedsYou(reply RoutinesReply, id string) bool {
	status := reply.LastRunStatus[id]
	return status == "dispatch_failed" || status == "skipped_unavailable" || status == "script_failed"
}

func RoutineLook(status string, enabled bool) string {
	if status == "dispatch_failed" || status == "script_failed" {
		return "error"
	}
	if status == "skipped_unavailable" {
		return "waiting"
	}
	if !enabled || status == "" || strings.HasPrefix(status, "skipped_") {
		return "idle"
	}
	return "done"
}

func MatchesFilter(a Automation, filter int) bool {
	switch filter {
	case 1:
		mode := a.TriggerMode()
		return mode == "schedule" || mode == "hybrid"
	case 2:
		mode := a.TriggerMode()
		return mode == "event" || mode == "hybrid"
	}
	return true
}

type Section struct {
	Key  string
	Rows []Automation
}

func Sections(reply RoutinesReply, filter int) []Section {
	var need, active, paused []Automation
	for _, a := range reply.Automations {
		if !MatchesFilter(a, filter) {
			continue
		}
		switch {
		case RoutineNeedsYou(reply, a.ID):
			need = append(need, a)
		case a.Enabled:
			active = append(active, a)
		default:
			paused = append(paused, a)
		}
	}
	return []Section{
		{Key: "routines.needYou", Rows: need},
		{Key: "routines.active", Rows: active},
		{Key: "routines.paused", Rows: paused},
	}
}

func VisibleRows(reply RoutinesReply, filter int) []Automation {
	var out []Automation
	for _, s := range Sections(reply, filter) {
		out = append(out, s.Rows...)
	}
	return out
}

type engineChoice struct {
	vendor string
	model  string
}

func (m *Model) choicesFor(a Automation) []engineChoice {
	var backups []engineChoice
	for _, item := range strings.Split(a.EngineFallback, ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		parts := strings.SplitN(item, ":", 2)
		vendor := strings.TrimSpace(parts[0])
		model := ""
		if len(parts) > 1 {
			model = strings.TrimSpace(parts[1])
		}
		if vendor == "" {
			continue
		}
		backups = append(backups, engineChoice{vendor: vendor, model: model})
	}
	primaryVendor := a.Vendor
	primaryModel := a.Model
	if primaryVendor == "" && len(backups) > 0 {
		primaryVendor = backups[0].vendor
		primaryModel = backups[0].model
		backups = backups[1:]
	}
	if primaryVendor == "" {
		primaryVendor = m.defaultVendorFor(a)
	}
	if primaryVendor == "" {
		if es := m.Engines.Peek(); len(es) > 0 {
			primaryVendor = es[0].ID
		}
	}
	if primaryVendor == "" {
		return backups
	}
	out := []engineChoice{{vendor: primaryVendor, model: primaryModel}}
	for _, b := range backups {
		if b.vendor == primaryVendor {
			continue
		}
		out = append(out, b)
	}
	return out
}

func encodeEngineFallback(choices []engineChoice) string {
	if len(choices) <= 1 {
		return ""
	}
	parts := make([]string, 0, len(choices)-1)
	for _, c := range choices[1:] {
		if c.model != "" {
			parts = append(parts, c.vendor+":"+c.model)
		} else {
			parts = append(parts, c.vendor)
		}
	}
	return strings.Join(parts, ",")
}

func OutcomeOf(run Run) string {
	switch run.Status {
	case "dispatched", "revived", "ran":
		return "ok"
	case "skipped_blocked":
		return "blocked"
	case "dispatch_failed", "skipped_unavailable", "script_failed":
		return "failed"
	}
	return "skipped"
}

func FilterRuns(runs []Run, outcome string) []Run {
	out := make([]Run, 0, len(runs))
	for _, r := range runs {
		if outcome == "" || OutcomeOf(r) == outcome {
			out = append(out, r)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		ti := parseISO(out[i].At)
		tj := parseISO(out[j].At)
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return out[i].RunNumber > out[j].RunNumber
	})
	return out
}

type RunGroup struct {
	Runs []Run
}

func GroupRuns(runs []Run) []RunGroup {
	var groups []RunGroup
	for _, r := range runs {
		var last *Run
		if len(groups) > 0 && len(groups[len(groups)-1].Runs) > 0 {
			g := &groups[len(groups)-1]
			last = &g.Runs[len(g.Runs)-1]
		}
		same := last != nil && last.TaskID == "" && r.TaskID == "" &&
			respText(*last) == respText(r) &&
			last.Engine == r.Engine && last.EngineModel == r.EngineModel && last.EngineSwitch == r.EngineSwitch &&
			last.Status == r.Status && last.Trigger == r.Trigger && last.Error == r.Error &&
			blockedReason(*last) == blockedReason(r)
		if same {
			groups[len(groups)-1].Runs = append(groups[len(groups)-1].Runs, r)
		} else {
			groups = append(groups, RunGroup{Runs: []Run{r}})
		}
	}
	return groups
}

func respText(r Run) string {
	if r.Response == nil {
		return ""
	}
	return r.Response.Text
}

func blockedReason(r Run) string {
	if r.Blocked == nil {
		return ""
	}
	return r.Blocked.Reason
}
