package archiveflow

import (
	"slices"
	"strconv"
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Machines struct {
	Machines []struct {
		Alias        string `json:"alias"`
		Sandbox      bool   `json:"sandbox"`
		SandboxOwner string `json:"sandboxOwner"`
	} `json:"machines"`
}

type preflightRow struct {
	TaskID            string `json:"taskId"`
	Live              int    `json:"live"`
	Blocked           string `json:"blocked"`
	Lost              bool   `json:"lost"`
	BackgroundUnknown bool   `json:"backgroundUnknown"`
}

func Reach(rows []state.Task, id string) []state.Task {
	ids := map[string]bool{id: true}
	for grew := true; grew; {
		grew = false
		for _, r := range rows {
			if r.ParentTaskID != "" && ids[r.ParentTaskID] && !ids[r.ID] {
				ids[r.ID], grew = true, true
			}
		}
	}
	var out []state.Task
	for _, r := range rows {
		if ids[r.ID] {
			out = append(out, r)
		}
	}
	return out
}

func Split(rows, others []state.Task, owners map[string]bool) (targets []state.Task, busy map[string]bool, busyRows, sandboxed []state.Task) {
	busy = map[string]bool{}
	for _, row := range others {
		tree := Reach(rows, row.ID)
		if slices.ContainsFunc(tree, func(t state.Task) bool { return owners[t.ID] }) {
			sandboxed = append(sandboxed, row)
			continue
		}
		targets = append(targets, row)
		if slices.ContainsFunc(tree, func(t state.Task) bool {
			return t.Activity != nil && (t.Activity.State == "running" || t.Activity.State == "permission_needed")
		}) {
			busy[row.ID] = true
			busyRows = append(busyRows, row)
		}
	}
	return targets, busy, busyRows, sandboxed
}

func fill(key string, kv ...string) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func named(lines []string) string {
	const limit = 8
	out := strings.Join(lines[:min(len(lines), limit)], "\n")
	if more := len(lines) - limit; more > 0 {
		out += "\n+" + strconv.Itoa(more)
	}
	return out
}

func why(blocked string) string {
	switch blocked {
	case "working", "waiting", "queued", "background":
		return i18n.Peek("archive.why." + blocked)
	}
	return i18n.Peek("archive.why.unknown")
}

func live(app *state.App, t state.Task) bool {
	for _, tab := range t.TabStatus {
		if tab.Alive {
			return true
		}
	}
	for _, tab := range app.Tabs.Peek()[t.ID] {
		if (tab.Alive != nil && *tab.Alive) || (tab.EngineAlive != nil && *tab.EngineAlive) {
			return true
		}
	}
	return false
}

func stopNotes(going []state.Task, checked []preflightRow) []string {
	rows := map[string]preflightRow{}
	for _, r := range checked {
		rows[r.TaskID] = r
	}
	stops := 0
	var lost, unsure []string
	for _, t := range going {
		r := rows[t.ID]
		if r.Live > 0 {
			stops++
		}
		if r.Lost {
			lost = append(lost, t.Name())
		}
		if r.BackgroundUnknown {
			unsure = append(unsure, t.Name())
		}
	}
	var out []string
	if stops == 1 {
		out = append(out, i18n.Peek("archive.stopsOne"))
	} else if stops > 1 {
		out = append(out, fill("archive.stops", "count", strconv.Itoa(stops)))
	}
	if len(lost) > 0 {
		out = append(out, i18n.Peek("archive.lost")+"\n"+named(lost))
	}
	if len(unsure) > 0 {
		out = append(out, i18n.Peek("archive.backgroundUnknown")+"\n"+named(unsure))
	}
	return out
}

func busyKind(t state.Task, asked map[string]bool) string {
	activity, kind := "", ""
	if t.Activity != nil {
		activity = t.Activity.State
	}
	if t.RowStatus != nil {
		kind = t.RowStatus.Kind
	}
	switch {
	case activity == "permission_needed" || kind == "needs-input" || asked[t.ID]:
		return "waiting"
	case activity == "running" || kind == "running" || kind == "busy":
		return "working"
	}
	return ""
}

type manyPlan struct {
	blocked      map[string]string
	roots, going []state.Task
}

func planMany(rows []state.Task, gates []state.Gate, owners, picked map[string]bool, checked []preflightRow) manyPlan {
	byID := map[string]state.Task{}
	for _, t := range rows {
		byID[t.ID] = t
	}
	asked := map[string]bool{}
	for _, g := range gates {
		if g.Status == "open" {
			asked[g.TaskID] = true
		}
	}
	found := map[string]string{}
	for _, r := range checked {
		found[r.TaskID] = r.Blocked
	}
	p := manyPlan{blocked: map[string]string{}}
	var first []string
	for _, t := range rows {
		busy := found[t.ID]
		if busy == "" {
			busy = busyKind(t, asked)
		}
		bot := t.Connector == "bot" || t.Connector == "bot-chat"
		if t.Deleting || bot || t.Routine || (t.Machine != nil && t.Machine.Stale) || owners[t.ID] {
			p.blocked[t.ID] = i18n.Peek("archive.skip")
		} else if busy != "" {
			p.blocked[t.ID] = why(busy)
		} else {
			continue
		}
		first = append(first, t.ID)
	}
	for _, id := range first {
		child := byID[id].Name()
		reason := p.blocked[id]
		for up := byID[id].ParentTaskID; up != "" && p.blocked[up] == ""; up = byID[up].ParentTaskID {
			p.blocked[up] = fill("archive.childBusy", "child", child, "why", reason)
		}
	}
	under := map[string]bool{}
	var chosen []state.Task
	for _, t := range rows {
		if picked[t.ID] && p.blocked[t.ID] == "" {
			chosen = append(chosen, t)
			for _, c := range Reach(rows, t.ID) {
				if c.ID != t.ID {
					under[c.ID] = true
				}
			}
		}
	}
	for _, t := range chosen {
		if !under[t.ID] {
			p.roots = append(p.roots, t)
		}
	}
	for _, t := range rows {
		if under[t.ID] || slices.ContainsFunc(p.roots, func(r state.Task) bool { return r.ID == t.ID }) {
			p.going = append(p.going, t)
		}
	}
	return p
}
