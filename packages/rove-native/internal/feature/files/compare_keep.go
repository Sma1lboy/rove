package files

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type compareLeft struct {
	row    state.Task
	busy   bool
	reason string
}

type comparePlan struct {
	targets []state.Task
	busy    map[string]bool
	notes   []string
}

func compareErrorText(err error) string {
	var ae *bridge.APIError
	if (errors.As(err, &ae) && ae.Sent) || errors.Is(err, context.DeadlineExceeded) {
		return i18n.Peek("files.compare.resultUnknown")
	}
	return errorText(err)
}

func compareName(t state.Task) string {
	if t.Engine != nil {
		return t.Engine.Name + " (" + t.Branch + ")"
	}
	return t.Label
}

func compareNames(rows []state.Task) string {
	names := make([]string, len(rows))
	for i, r := range rows {
		names[i] = compareName(r)
	}
	return strings.Join(names, ", ")
}

func compareLeftNames(left []compareLeft) string {
	lines := make([]string, len(left))
	for i, l := range left {
		lines[i] = compareFill("files.compare.leftItem", "name", compareName(l.row), "reason", l.reason)
	}
	return strings.Join(lines, "\n")
}

func (m *Model) compareToast(kind, text string) {
	if c := m.cmp; c.ctx != nil {
		c.ctx.AddToast(ui.Toast{Type: kind, Title: text, Timeout: 5 * time.Second})
	}
}

func (m *Model) compareUnkeep(row state.Task) {
	c := m.cmp
	if c.working {
		return
	}
	c.working = true
	m.async(func() error {
		return m.do("task.keep", map[string]any{"taskId": row.ID, "kept": false}, nil)
	}, func(err error) {
		c.working = false
		if err != nil {
			m.compareToast("error", compareFill("files.compare.keepFailed", "error", compareErrorText(err)))
			return
		}
		m.compareToast("", compareFill("files.compare.unkeptToast", "title", row.Label))
	})
}

func (m *Model) compareKeep(keep state.Task, round []state.Task) {
	c := m.cmp
	if c.working || c.ask != nil && c.ask.busy {
		return
	}
	c.working = true
	m.async(func() error {
		for _, other := range round {
			if other.ID == keep.ID || !other.Kept {
				continue
			}
			if err := m.do("task.keep", map[string]any{"taskId": other.ID, "kept": false}, nil); err != nil {
				return err
			}
		}
		if keep.Kept {
			return nil
		}
		return m.do("task.keep", map[string]any{"taskId": keep.ID, "kept": true}, nil)
	}, func(err error) {
		if err != nil {
			c.working = false
			m.compareToast("error", compareFill("files.compare.keepFailed", "error", compareErrorText(err)))
			return
		}
		m.compareToast("", compareFill("files.compare.keptToast", "title", keep.Label))
		m.compareOfferArchive(keep, round)
	})
}

func (m *Model) comparePlanFor(others []state.Task, machines []compareMachine) comparePlan {
	rows := m.app.Payload.Peek().Tasks
	owners := map[string]bool{}
	for _, r := range machines {
		if r.Sandbox {
			owners[r.SandboxOwner] = true
		}
	}
	reach := func(row state.Task) []state.Task {
		ids := map[string]bool{row.ID: true}
		out := []state.Task{row}
		for grew := true; grew; {
			grew = false
			for _, r := range rows {
				if r.ParentTaskID != "" && ids[r.ParentTaskID] && !ids[r.ID] {
					ids[r.ID], grew = true, true
					out = append(out, r)
				}
			}
		}
		return out
	}
	plan := comparePlan{busy: map[string]bool{}}
	var busy, sandboxed []state.Task
	for _, row := range others {
		tree := reach(row)
		if slices.ContainsFunc(tree, func(t state.Task) bool { return owners[t.ID] }) {
			sandboxed = append(sandboxed, row)
			continue
		}
		plan.targets = append(plan.targets, row)
		if slices.ContainsFunc(tree, func(t state.Task) bool {
			return t.Activity != nil && (t.Activity.State == "running" || t.Activity.State == "permission_needed")
		}) {
			plan.busy[row.ID] = true
			busy = append(busy, row)
		}
	}
	if len(busy) > 0 {
		plan.notes = append(plan.notes, compareFill("files.compare.archiveBusy", "count", len(busy), "names", compareNames(busy)))
	}
	if len(sandboxed) > 0 {
		plan.notes = append(plan.notes, compareFill("files.compare.archiveSandbox", "count", len(sandboxed), "names", compareNames(sandboxed)))
	}
	return plan
}

func (m *Model) compareOfferArchive(keep state.Task, round []state.Task) {
	c := m.cmp
	var machines compareMachines
	m.async(func() error { return m.do("machines.list", nil, &machines) }, func(err error) {
		c.working = false
		if err != nil {
			m.compareToast("error", compareErrorText(err))
			return
		}
		var others []state.Task
		for _, r := range round {
			if r.ID != keep.ID {
				others = append(others, r)
			}
		}
		plan := m.comparePlanFor(others, machines.Machines)
		if len(plan.targets) == 0 {
			if len(plan.notes) > 0 {
				m.compareToast("error", strings.Join(plan.notes, "\n"))
			}
			return
		}
		body := compareFill("files.compare.archiveBodyOne")
		if len(plan.targets) > 1 {
			body = compareFill("files.compare.archiveBody", "count", len(plan.targets))
		}
		m.compareShow(&compareAsk{
			title:   i18n.Peek("files.compare.archiveTitle"),
			body:    strings.Join(append([]string{body}, plan.notes...), "\n\n"),
			confirm: i18n.Peek("files.compare.archiveConfirm"),
			run: func(ask *compareAsk) {
				m.compareArchive(ask, plan.targets, plan.busy, false)
			},
		})
	})
}

func (m *Model) compareOnUI(fn func()) {
	done := make(chan struct{})
	m.dispatch(func() {
		fn()
		close(done)
	})
	select {
	case <-done:
	case <-time.After(10 * time.Second):
	}
}

func (m *Model) compareArchiveOne(row state.Task, force bool) (gone bool, err error) {
	m.compareOnUI(func() {
		gone = m.app.Loaded.Peek() && !slices.ContainsFunc(m.app.Payload.Peek().Tasks, func(t state.Task) bool { return t.ID == row.ID })
	})
	if gone {
		return true, nil
	}
	var machines compareMachines
	if err := m.do("machines.list", nil, &machines); err != nil {
		return false, err
	}
	var targets int
	m.compareOnUI(func() { targets = len(m.comparePlanFor([]state.Task{row}, machines.Machines).targets) })
	if targets == 0 {
		return false, errors.New(i18n.Peek("files.compare.leftSandbox"))
	}
	args := map[string]any{"taskId": row.ID, "archived": true}
	if force {
		args["force"] = true
	}
	return false, m.do("task.archive", args, nil)
}

func (m *Model) compareArchive(ask *compareAsk, rows []state.Task, force map[string]bool, escalated bool) {
	c := m.cmp
	var left []compareLeft
	count := 0
	m.async(func() error {
		for _, row := range rows {
			gone, err := m.compareArchiveOne(row, force[row.ID])
			if gone {
				continue
			}
			if err == nil {
				count++
				continue
			}
			var ae *bridge.APIError
			if errors.As(err, &ae) && ae.Code == "TASK_BUSY" {
				left = append(left, compareLeft{row: row, busy: true, reason: i18n.Peek("files.compare.leftBusy")})
			} else {
				left = append(left, compareLeft{row: row, reason: compareErrorText(err)})
			}
		}
		return nil
	}, func(error) {
		ask.busy = false
		if count == 1 {
			m.compareToast("", i18n.Peek("files.compare.archivedOne"))
		} else if count > 1 {
			m.compareToast("", compareFill("files.compare.archived", "count", count))
		}
		open := c.ask == ask && c.askOpen.Peek()
		if len(left) > 0 && open && !escalated {
			again := make([]state.Task, len(left))
			busy := map[string]bool{}
			for i, l := range left {
				again[i] = l.row
				busy[l.row.ID] = l.busy
			}
			ask.title = i18n.Peek("files.compare.leftTitle")
			ask.body = i18n.Peek("files.compare.leftHere") + "\n" + compareLeftNames(left)
			ask.confirm = i18n.Peek("files.compare.leftRetry")
			ask.danger = true
			ask.run = func(ask *compareAsk) { m.compareArchive(ask, again, busy, true) }
			m.compareBump()
			return
		}
		if len(left) > 0 {
			m.compareToast("error", compareFill("files.compare.leftToast", "names", compareLeftNames(left)))
		}
		if c.ask == ask {
			c.ask = nil
			c.askOpen.Set(false)
		}
		m.compareBump()
	})
}
