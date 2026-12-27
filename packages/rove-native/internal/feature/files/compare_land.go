package files

import (
	"errors"
	"slices"
	"strings"

	"rove-native/internal/archiveflow"
	"rove-native/internal/i18n"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

type leftBehind struct{ left []compareLeft }

func (e *leftBehind) Error() string { return compareLeftNames(e.left) }

func compareCount(key string, count int) string {
	if count == 1 {
		return compareFill(key + "One")
	}
	return compareFill(key, "count", count)
}

func (m *Model) compareLand(winner state.Task, round []state.Task) {
	c := m.cmp
	if c.working {
		return
	}
	c.working = true
	var others []state.Task
	for _, r := range round {
		if r.ID != winner.ID {
			others = append(others, r)
		}
	}
	if winner.Machine != nil {
		m.comparePublish(winner, len(others))
		return
	}
	var machines compareMachines
	m.async(func() error { return m.do("machines.list", nil, &machines) }, func(err error) {
		c.working = false
		if err != nil {
			m.compareToast("error", compareErrorText(err))
			return
		}
		m.compareOpenLand(winner, round, m.comparePlanFor(others, machines.Machines))
	})
}

func (m *Model) comparePublish(winner state.Task, others int) {
	var diff struct {
		Files []struct {
			Scope string `json:"scope"`
		} `json:"files"`
	}
	m.async(func() error { return m.do("diff.files", map[string]any{"taskId": winner.ID}, &diff) }, func(err error) {
		m.cmp.working = false
		if err != nil {
			m.compareToast("error", compareErrorText(err))
			return
		}
		uncommitted := 0
		for _, f := range diff.Files {
			if f.Scope == "working" {
				uncommitted++
			}
		}
		var notes []string
		if uncommitted > 0 {
			notes = append(notes, compareCount("files.compare.publishUncommitted", uncommitted))
		}
		if others > 0 {
			notes = append(notes, compareCount("files.compare.publishOthers", others))
		}
		landflow.Open(m.app, landflow.Target{TaskID: winner.ID, Branch: winner.Branch, Notes: notes})
	})
}

func (m *Model) compareOpenLand(winner state.Task, round []state.Task, plan comparePlan) {
	var left []compareLeft
	landed := false
	leftToast := func() {
		m.compareToast("error", compareFill("files.compare.leftToast", "names", compareLeftNames(left)))
	}
	archive := func(rows []state.Task, force map[string]bool) {
		var count int
		left, count = m.compareArchiveRows(rows, force)
		m.compareOnUI(func() { m.compareArchivedToast(count) })
	}
	target := landflow.Target{
		TaskID: winner.ID, Branch: winner.Branch, Notes: slices.Clone(plan.notes),
		OnMerged: func(dialogOpen func() bool) error {
			landed = true
			if err := m.compareMarkKept(winner, round); err != nil {
				m.compareOnUI(func() {
					m.compareToast("error", compareFill("files.compare.keepFailed", "error", compareErrorText(err)))
				})
				return nil
			}
			archive(plan.targets, plan.busy)
			if len(left) == 0 {
				return nil
			}
			open := false
			m.compareOnUI(func() {
				if open = dialogOpen(); !open {
					leftToast()
				}
			})
			if !open {
				return nil
			}
			return &leftBehind{left: left}
		},
		OnLanded: func() {
			if landed {
				archiveflow.OfferArchive(m.app, winner.ID)
			}
		},
		Escalate: &landflow.Escalation{
			Match: func(err error) bool {
				var e *leftBehind
				return errors.As(err, &e)
			},
			Title: func(error) string { return i18n.Peek("files.compare.leftTitle") },
			Body: func(err error) string {
				return strings.Join([]string{i18n.Peek("files.compare.leftLanded"), compareLeftNames(left)}, "\n")
			},
			Label: i18n.Peek("files.compare.leftRetry"),
			Run: func(error) error {
				rows := make([]state.Task, len(left))
				force := map[string]bool{}
				for i, l := range left {
					rows[i] = l.row
					force[l.row.ID] = l.busy
				}
				archive(rows, force)
				if len(left) > 0 {
					m.compareOnUI(leftToast)
				}
				return nil
			},
		},
	}
	if count := len(plan.targets); count > 0 {
		target.Notes = append([]string{compareCount("files.compare.landArchives", count)}, plan.notes...)
		target.ConfirmLabel = i18n.Peek("files.compare.landArchive")
	}
	landflow.Open(m.app, target)
}

func (m *Model) compareMarkKept(keep state.Task, round []state.Task) error {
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
}
