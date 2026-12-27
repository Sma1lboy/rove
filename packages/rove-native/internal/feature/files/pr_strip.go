package files

import (
	"strings"

	"rove-native/internal/archiveflow"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/landflow"
)

type prAction struct {
	kind  string
	label string
}

func prCodeAway(t bridge.TaskRow) bool {
	return (t.Machine != nil && t.Machine.Stale) || (t.WorkspaceOn != "" && (t.OwnsBranch == nil || !*t.OwnsBranch))
}

func prOwnsWorktree(t bridge.TaskRow) bool {
	ownsCode := t.Kind == "task" || (t.WorkspaceOn != "" && t.OwnsBranch != nil && *t.OwnsBranch)
	return ownsCode && !t.NoWorktree && !prCodeAway(t) && !t.Archived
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

func prHeadDiffers(t bridge.TaskRow) bool {
	return t.Changes != nil && t.Changes.Head != "" && t.PR != nil && t.PR.HeadSha != "" && t.Changes.Head != t.PR.HeadSha
}

func prAsksForPR(t bridge.TaskRow) bool {
	noRepo := t.NoProject || (t.Changes != nil && t.Changes.NoRepo)
	return t.PR == nil && prOwnsWorktree(t) && !noRepo && (t.SessionPRs == nil || len(*t.SessionPRs) == 0)
}

func prCodeHost(t bridge.TaskRow) string {
	if t.Machine != nil {
		return t.Machine.Label
	}
	return t.WorkspaceOn
}

func prOpen(pr *bridge.TaskPR) bool {
	return pr.Lifecycle == "open" || pr.Lifecycle == "ready_to_merge"
}

func prStateActions(t bridge.TaskRow) []string {
	pr := t.PR
	if pr == nil {
		if !prAsksForPR(t) {
			return nil
		}
		if prAhead(t) {
			return []string{"createPR", "land"}
		}
		return []string{"createPR"}
	}
	if pr.Lifecycle == "merged" && !t.Archived {
		return []string{"archive"}
	}
	if !prOpen(pr) {
		return nil
	}
	var out []string
	if strings.EqualFold(pr.Mergeable, "CONFLICTING") || t.PrChip == "conflict" {
		out = append(out, "conflicts")
	}
	if pr.CheckState == "failing" {
		out = append(out, "fixCI")
	}
	if strings.EqualFold(pr.ReviewDecision, "CHANGES_REQUESTED") {
		out = append(out, "comments")
	}
	if len(out) > 0 || t.Archived {
		return out
	}
	if strings.EqualFold(pr.MergeState, "BEHIND") {
		return []string{"behind"}
	}
	if !t.PrChipStale && pr.URL != "" && pr.HeadSha != "" && pr.CheckState == "passing" && pr.MergeState == "CLEAN" {
		return []string{"merge"}
	}
	return nil
}

func prActionsFor(t bridge.TaskRow) []prAction {
	if prCodeAway(t) {
		return nil
	}
	var kinds []string
	if prDirty(t) {
		kinds = append(kinds, "commit")
	}
	out := []prAction{}
	for _, kind := range append(kinds, prStateActions(t)...) {
		key := map[string]string{
			"commit": "files.stripCommit", "createPR": "files.stripCreate", "conflicts": "files.stripConflicts",
			"fixCI": "files.stripFix", "comments": "files.stripComments", "behind": "files.stripBehind",
			"merge": "files.stripMerge", "archive": "files.stripArchive", "land": "files.stripLand",
		}[kind]
		if kind == "land" && prCodeHost(t) != "" {
			key = "files.stripPublish"
		}
		out = append(out, prAction{kind: kind, label: i18n.Peek(key)})
	}
	return out
}

func prWait(t bridge.TaskRow) string {
	pr := t.PR
	if pr == nil || t.Archived || prCodeAway(t) || !prOpen(pr) {
		return ""
	}
	if actions := prStateActions(t); len(actions) > 0 {
		if actions[0] == "behind" {
			return "behind"
		}
		return ""
	}
	state := strings.ToUpper(pr.MergeState)
	switch {
	case t.PrChipStale:
		return "stale"
	case state == "DRAFT":
		return "draft"
	case pr.CheckState == "pending":
		return "pending"
	case strings.EqualFold(pr.ReviewDecision, "REVIEW_REQUIRED"):
		return "review"
	case state == "BLOCKED":
		return "blocked"
	case pr.CheckState == "none":
		return "noChecks"
	case state == "UNSTABLE":
		return "unstable"
	}
	return "unknown"
}

func (m *Model) runPrAction(sess *session, task bridge.TaskRow, kind string) {
	switch kind {
	case "archive":
		archiveflow.Open(m.app, task.ID)
		return
	case "merge":
		m.mergePR(task)
		return
	case "land":
		landed := false
		landflow.Open(m.app, landflow.Target{
			TaskID: task.ID, Branch: task.Branch,
			OnMerged: func(func() bool) error { landed = true; return nil },
			OnLanded: func() {
				if landed {
					archiveflow.OfferArchive(m.app, task.ID)
				}
			},
		})
		return
	}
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
				m.setFileNotice(sess, kit.ErrorText(err), true)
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
			m.setFileNotice(sess, kit.ErrorText(err), true)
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
