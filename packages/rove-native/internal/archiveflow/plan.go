package archiveflow

import (
	"slices"
	"strconv"
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const named = 8

type check struct {
	TaskID            string `json:"taskId"`
	Live              int    `json:"live"`
	Blocked           string `json:"blocked"`
	Lost              bool   `json:"lost"`
	BackgroundUnknown bool   `json:"backgroundUnknown"`
}

type machine struct {
	Alias        string `json:"alias"`
	Sandbox      bool   `json:"sandbox"`
	SandboxOwner string `json:"sandboxOwner"`
}

type snapshot struct {
	rows  []state.Task
	tabs  map[string][]state.Tab
	gates []state.Gate
	boxes []machine
}

func fill(key string, kv ...string) string {
	out := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		out = strings.ReplaceAll(out, "{"+kv[i]+"}", kv[i+1])
	}
	return out
}

func list(names []string) string {
	if len(names) <= named {
		return strings.Join(names, "\n")
	}
	return strings.Join(names[:named], "\n") + "\n+" + strconv.Itoa(len(names)-named)
}

func why(blocked string) string {
	if blocked == "unknown" {
		return i18n.Peek("archive.unread")
	}
	return i18n.Peek("archive." + blocked)
}

func subtree(rows []state.Task, id string) map[string]bool {
	ids := map[string]bool{id: true}
	for grew := true; grew; {
		grew = false
		for _, row := range rows {
			if row.ParentTaskID != "" && ids[row.ParentTaskID] && !ids[row.ID] {
				ids[row.ID], grew = true, true
			}
		}
	}
	return ids
}

func within(rows []state.Task, ids map[string]bool) []state.Task {
	var out []state.Task
	for _, row := range rows {
		if ids[row.ID] {
			out = append(out, row)
		}
	}
	return out
}

func (s snapshot) live(t state.Task) bool {
	for _, tab := range t.TabStatus {
		if tab.Alive {
			return true
		}
	}
	return slices.ContainsFunc(s.tabs[t.ID], func(tab state.Tab) bool {
		return tab.Alive != nil && *tab.Alive || tab.EngineAlive != nil && *tab.EngineAlive
	})
}

func stopNotes(going []state.Task, checked []check) []string {
	rows := map[string]check{}
	for _, c := range checked {
		rows[c.TaskID] = c
	}
	live := 0
	var lost, unsure []string
	for _, t := range going {
		c := rows[t.ID]
		if c.Live > 0 {
			live++
		}
		if c.Lost {
			lost = append(lost, t.Name())
		}
		if c.BackgroundUnknown {
			unsure = append(unsure, t.Name())
		}
	}
	var notes []string
	if live == 1 {
		notes = append(notes, i18n.Peek("archive.stopsOne"))
	} else if live > 1 {
		notes = append(notes, fill("archive.stops", "count", strconv.Itoa(live)))
	}
	if len(lost) > 0 {
		notes = append(notes, i18n.Peek("archive.lost")+"\n"+list(lost))
	}
	if len(unsure) > 0 {
		notes = append(notes, i18n.Peek("archive.backgroundUnknown")+"\n"+list(unsure))
	}
	return notes
}

type plan struct {
	blocked      map[string]string
	roots, going []state.Task
}

func (s snapshot) busyKind(t state.Task, asked map[string]bool) string {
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

func (s snapshot) plan(picked map[string]bool, checked []check) plan {
	byID := map[string]state.Task{}
	for _, t := range s.rows {
		byID[t.ID] = t
	}
	owners, asked, found := map[string]bool{}, map[string]bool{}, map[string]string{}
	for _, box := range s.boxes {
		owners[box.SandboxOwner] = box.Sandbox
	}
	for _, gate := range s.gates {
		if gate.Status == "open" {
			asked[gate.TaskID] = true
		}
	}
	for _, c := range checked {
		found[c.TaskID] = c.Blocked
	}
	blocked := map[string]string{}
	var held []string
	for _, t := range s.rows {
		busy := found[t.ID]
		if busy == "" {
			busy = s.busyKind(t, asked)
		}
		switch {
		case t.Deleting || t.Connector == "bot" || t.Connector == "bot-chat" || t.Routine || t.Machine != nil && t.Machine.Stale || owners[t.ID]:
			blocked[t.ID] = i18n.Peek("archive.skip")
		case busy != "":
			blocked[t.ID] = why(busy)
		default:
			continue
		}
		held = append(held, t.ID)
	}
	for _, id := range held {
		child := id
		if t, ok := byID[id]; ok {
			child = t.Name()
		}
		for up := byID[id].ParentTaskID; up != "" && blocked[up] == ""; up = byID[up].ParentTaskID {
			blocked[up] = fill("archive.childBusy", "child", child, "why", blocked[id])
		}
	}
	p := plan{blocked: blocked}
	var chosen []state.Task
	under := map[string]bool{}
	for _, t := range s.rows {
		if !picked[t.ID] || blocked[t.ID] != "" {
			continue
		}
		chosen = append(chosen, t)
		for id := range subtree(s.rows, t.ID) {
			if id != t.ID {
				under[id] = true
			}
		}
	}
	roots := map[string]bool{}
	for _, t := range chosen {
		if !under[t.ID] {
			p.roots = append(p.roots, t)
			roots[t.ID] = true
		}
	}
	for _, t := range s.rows {
		if under[t.ID] || roots[t.ID] {
			p.going = append(p.going, t)
		}
	}
	return p
}
