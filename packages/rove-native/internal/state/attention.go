package state

import (
	"math"
	"sort"
)

var InboxSections = []string{"decisions", "exceptions", "review", "later"}

func IsRoutineState(s string) bool { return s == "routine_failed" }

func InboxSection(a Attention) string {
	switch {
	case a.State == "decision_needed":
		return "decisions"
	case a.Later:
		return "later"
	case a.State == "permission_needed":
		return "decisions"
	case a.State == "turn_complete":
		return "review"
	}
	return "exceptions"
}

func AttentionKey(a Attention) string {
	if a.EpisodeKey != "" {
		return a.EpisodeKey
	}
	return a.TaskID + ":" + a.TabID
}

type Badge struct {
	Mark     string
	Tone     string
	StateKey string
}

func InboxBadge(state string, interrupted, owed bool) Badge {
	switch {
	case owed:
		return Badge{"!", "warning", "inbox.state.answerWaiting"}
	case interrupted:
		return Badge{"!", "attention", "inbox.state.interrupted"}
	}
	switch state {
	case "permission_needed":
		return Badge{"?", "warning", "inbox.state.needsInput"}
	case "turn_complete":
		return Badge{"✓", "success", "inbox.state.done"}
	case "rate_limited":
		return Badge{"◷", "warning", "inbox.state.rateLimited"}
	case "dead":
		return Badge{"†", "attention", "inbox.state.dead"}
	case "restored":
		return Badge{"!", "attention", "inbox.state.restored"}
	case "decision_needed":
		return Badge{"?", "warning", "inbox.state.decision"}
	case "routine_failed":
		return Badge{"↻", "attention", "inbox.state.routineFailed"}
	case "report_missing":
		return Badge{"!", "warning", "inbox.state.reportMissing"}
	}
	return Badge{"!", "attention", "inbox.state.error"}
}

func SortAttention(rows []Attention, tasks []Task) []Attention {
	rank := make(map[string]int, len(tasks))
	for i, t := range tasks {
		rank[t.ID] = i
	}
	band := func(a Attention) int {
		section := InboxSection(a)
		for i, name := range InboxSections {
			if name == section {
				return i
			}
		}
		return len(InboxSections)
	}
	at := func(a Attention) int {
		if i, ok := rank[a.TaskID]; ok {
			return i
		}
		return math.MaxInt
	}
	out := append([]Attention(nil), rows...)
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if band(a) != band(b) {
			return band(a) < band(b)
		}
		if a.At != b.At {
			return a.At < b.At
		}
		if at(a) != at(b) {
			return at(a) < at(b)
		}
		return AttentionKey(a) < AttentionKey(b)
	})
	return out
}

func NextAttention(p Payload, tabs map[string][]Tab, taskID, tabID string) (Attention, bool) {
	live := make(map[string]bool, len(p.Tasks))
	for _, t := range p.Tasks {
		live[t.ID] = true
	}
	var ordered []Attention
	for _, row := range SortAttention(AvailableAttention(p, tabs), p.Tasks) {
		if !row.Later && (IsRoutineState(row.State) || row.TaskID == "" || live[row.TaskID]) {
			ordered = append(ordered, row)
		}
	}
	if len(ordered) == 0 {
		return Attention{}, false
	}
	for i, row := range ordered {
		if taskID != "" && row.TaskID == taskID && row.TabID == tabID {
			return ordered[(i+1)%len(ordered)], true
		}
	}
	return ordered[0], true
}

func AvailableAttention(p Payload, tabs map[string][]Tab) []Attention {
	live := make(map[string]bool, len(p.Tasks))
	for _, t := range p.Tasks {
		if !t.Deleting {
			live[t.ID] = true
		}
	}
	out := make([]Attention, 0, len(p.Attention))
	for _, row := range p.Attention {
		if row.GateID != "" || row.State == "decision_needed" || IsRoutineState(row.State) {
			out = append(out, row)
			continue
		}
		if row.TaskID == "" || !live[row.TaskID] {
			continue
		}
		if row.State == "report_missing" || row.TabID == "" {
			out = append(out, row)
			continue
		}
		if list, ok := tabs[row.TaskID]; ok {
			found := false
			for _, tb := range list {
				if tb.ID == row.TabID {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		out = append(out, row)
	}
	return out
}

func PendingCount(p Payload, tabs map[string][]Tab) int {
	n := 0
	for _, row := range AvailableAttention(p, tabs) {
		if !row.Later {
			n++
		}
	}
	return n
}
