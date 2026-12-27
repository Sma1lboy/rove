package kanban

import "sort"

const columnCap = 20

type Column struct {
	Key       string
	Issues    []Issue
	Hidden    int
	Attention int
}

func (m *Model) TaskGroupMap() map[string]string {
	out := map[string]string{}
	for _, t := range m.app.Tasks.Peek() {
		if t.Group != "" {
			out[t.ID] = t.Group
		}
	}
	return out
}

func (m *Model) TaskExistsMap() map[string]bool {
	out := map[string]bool{}
	for _, t := range m.app.Tasks.Peek() {
		out[t.ID] = true
	}
	return out
}

func IssueColumnKey(issue Issue, taskExists map[string]bool) string {
	switch issue.Status {
	case "done":
		return "done"
	case "hold":
		return "parked"
	}
	if issue.TaskID != "" && taskExists[issue.TaskID] {
		return "in_progress"
	}
	if issue.Status == "doing" {
		return "in_progress"
	}
	return "backlog"
}

func compareIssues(a, b Issue) bool {
	if a.Created != b.Created {
		return a.Created > b.Created
	}
	return a.ID > b.ID
}

func ColumnsFor(board Board, taskGroup map[string]string, taskExists map[string]bool) []Column {
	buckets := map[string][]Issue{"backlog": {}, "in_progress": {}, "parked": {}, "done": {}}
	for _, issue := range board.Issues {
		key := IssueColumnKey(issue, taskExists)
		buckets[key] = append(buckets[key], issue)
	}
	order := []string{"backlog", "in_progress", "parked", "done"}
	cols := make([]Column, 0, len(order))
	for _, key := range order {
		list := buckets[key]
		sort.SliceStable(list, func(i, j int) bool { return compareIssues(list[i], list[j]) })
		col := Column{Key: key}
		if key == "in_progress" {
			var attention, rest []Issue
			for _, issue := range list {
				if issue.TaskID != "" && taskGroup[issue.TaskID] == "waiting-on-you" {
					attention = append(attention, issue)
				} else {
					rest = append(rest, issue)
				}
			}
			col.Attention = len(attention)
			list = append(attention, rest...)
		}
		if (key == "done" || key == "parked") && len(list) > columnCap {
			col.Hidden = len(list) - columnCap
			list = list[:columnCap]
		}
		col.Issues = list
		cols = append(cols, col)
	}
	return cols
}

func MoveSelection(cols []Column, current int, dir string) int {
	first := 0
	for _, c := range cols {
		if len(c.Issues) > 0 {
			first = c.Issues[0].ID
			break
		}
	}
	if current == 0 {
		return first
	}
	col, row := -1, -1
	for ci, c := range cols {
		for ri, issue := range c.Issues {
			if issue.ID == current {
				col, row = ci, ri
				break
			}
		}
		if col >= 0 {
			break
		}
	}
	if col < 0 {
		return first
	}
	if dir == "up" || dir == "down" {
		list := cols[col].Issues
		next := row - 1
		if dir == "down" {
			next = row + 1
		}
		if next < 0 {
			next = 0
		}
		if next >= len(list) {
			next = len(list) - 1
		}
		if next >= 0 && next < len(list) {
			return list[next].ID
		}
		return current
	}
	step := 1
	if dir == "left" {
		step = -1
	}
	for c := col + step; c >= 0 && c < len(cols); c += step {
		list := cols[c].Issues
		if len(list) == 0 {
			continue
		}
		idx := row
		if idx >= len(list) {
			idx = len(list) - 1
		}
		return list[idx].ID
	}
	return current
}

func (m *Model) StatusForColumn(key string) string {
	switch key {
	case "in_progress":
		return "doing"
	case "parked":
		return "hold"
	case "done":
		return "done"
	}
	return "open"
}
