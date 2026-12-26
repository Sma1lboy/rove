package files

import (
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type prAction struct {
	kind  string
	label string
}

func prOwnsWorktree(t bridge.TaskRow) bool {
	return !t.NoProject && !t.NoWorktree && !t.Archived && t.Repo != ""
}

func prDirty(t bridge.TaskRow) bool {
	if !prOwnsWorktree(t) || t.Changes == nil || t.Changes.Unreadable {
		return false
	}
	added, deleted := 0, 0
	if t.Changes.Added != nil {
		added = *t.Changes.Added
	}
	if t.Changes.Deleted != nil {
		deleted = *t.Changes.Deleted
	}
	return added+deleted > 0
}

func prAhead(t bridge.TaskRow) bool {
	return t.Changes != nil && t.Changes.Ahead != nil && *t.Changes.Ahead > 0
}

func prAsksForPR(t bridge.TaskRow) bool {
	return t.PR == nil && prOwnsWorktree(t) && (t.SessionPRs == nil || len(*t.SessionPRs) == 0)
}

func prActionsFor(t bridge.TaskRow) []prAction {
	if t.NoWorktree || t.NoProject || t.Repo == "" {
		return nil
	}
	var out []prAction
	add := func(kind, key string) {
		out = append(out, prAction{kind: kind, label: i18n.Peek(key)})
	}
	if prDirty(t) {
		add("commit", "files.stripCommit")
	}
	pr := t.PR
	if pr == nil {
		if prAsksForPR(t) {
			add("createPR", "files.stripCreate")
		}
		return out
	}
	if pr.Lifecycle == "merged" {
		return out
	}
	if pr.Lifecycle != "open" && pr.Lifecycle != "ready_to_merge" {
		return out
	}
	conflict := strings.EqualFold(pr.Mergeable, "CONFLICTING") || t.PrChip == "conflict"
	if conflict {
		add("conflicts", "files.stripConflicts")
	}
	if pr.CheckState == "failing" {
		add("fixCI", "files.stripFix")
	}
	if strings.EqualFold(pr.ReviewDecision, "CHANGES_REQUESTED") {
		add("comments", "files.stripComments")
	}
	if len(out) > 0 || t.Archived {
		return out
	}
	if strings.EqualFold(pr.MergeState, "BEHIND") {
		add("behind", "files.stripBehind")
	}
	return out
}

func (m *Model) runPrAction(sess *session, task bridge.TaskRow, kind string) {
	if kind == "fixCI" {
		var res struct {
			Outcome string `json:"outcome"`
			Detail  string `json:"detail"`
		}
		target := m.engineTarget(task.ID)
		m.async(func() error {
			return m.do("task.fixChecks", target(), &res)
		}, func(err error) {
			switch {
			case err != nil && strings.Contains(err.Error(), "INPUT_TYPED"):
				m.setFileNotice(sess, i18n.Peek("files.stripFixTyped"), true)
			case err != nil:
				m.setFileNotice(sess, errorText(err), true)
			case res.Outcome == "none":
				m.setFileNotice(sess, i18n.Peek("files.stripFixNone"), true)
			case res.Outcome == "unavailable":
				m.setFileNotice(sess, strings.ReplaceAll(i18n.Peek("files.stripFixUnavailable"), "{detail}", res.Detail), true)
			default:
				m.setFileNotice(sess, i18n.Peek("files.stripFixSent"), false)
			}
		})
		return
	}
	var res struct {
		Prompt string `json:"prompt"`
	}
	m.async(func() error {
		return m.do("task.prompt", map[string]any{"taskId": task.ID, "kind": kind}, &res)
	}, func(err error) {
		if err != nil {
			m.setFileNotice(sess, errorText(err), true)
			return
		}
		if res.Prompt == "" {
			m.setFileNotice(sess, i18n.Peek("files.stripNoEngine"), true)
			return
		}
		if composerHandle.SetDraftFor == nil && composerHandle.SetDraft == nil {
			m.setFileNotice(sess, i18n.Peek("files.stripNoEngine"), true)
			return
		}
		existing := ""
		if composerHandle.DraftFor != nil {
			existing = composerHandle.DraftFor(task.ID)
		}
		text := res.Prompt
		if strings.TrimSpace(existing) != "" {
			text = strings.TrimRight(existing, "\n") + "\n" + res.Prompt
		}
		if composerHandle.SetDraftFor != nil {
			composerHandle.SetDraftFor(task.ID, text)
		} else {
			composerHandle.SetDraft(text)
		}
		if composerHandle.Focus != nil {
			composerHandle.Focus()
		}
		m.setFileNotice(sess, i18n.Peek("files.stripFilled"), false)
	})
}

func (m *Model) setFileNotice(sess *session, text string, isErr bool) {
	m.dispatch(func() {
		sess.fileNotice = text
		sess.fileNoticeErr = isErr
		m.bump(sess)
	})
}
