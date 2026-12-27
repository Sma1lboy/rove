package landflow

import (
	"rove-native/internal/kit"
	"strconv"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Hooks struct {
	Prefill func(app *state.App, taskID, text string) bool
	// Archive reads what would be lost or stopped and asks before writing.
	Archive func(app *state.App, taskID string)
}

var hooks Hooks

func SetHooks(h Hooks) { hooks = h }

type step int

const (
	stepLandConflicts step = iota
	stepCommit
	stepAgain
	stepArchive
)

type next struct {
	title, body, label string
	step               step
}

func landNext(pf Preflight, branch string) *next {
	mk := func(title, body, label string, s step) *next { return &next{title, body, label, s} }
	peek := i18n.Peek
	if len(pf.Repos) <= 1 {
		for _, pr := range pf.PRs {
			if pr.NewCommits == nil || *pr.NewCommits != 0 {
				continue
			}
			number := "?"
			if pr.Number > 0 {
				number = strconv.Itoa(pr.Number)
			}
			title, body := peek("landflow.prMergedTitle"), Fill("landflow.prMergedNothing", "number", number)
			var files []string
			dirty := false
			if pf.Refusal == "EMPTY_BRANCH_DIRTY_WORKTREE" {
				files, dirty = pf.DirtyFiles, pf.DirtyFiles != nil
			} else if pf.Keeps != nil && pf.Keeps.Why == "uncommitted" {
				files, dirty = pf.Keeps.Files, pf.Keeps.Files != nil
			}
			if !dirty {
				return mk(title, body, peek("landflow.archive"), stepArchive)
			}
			return mk(title, body+"\n\n"+Fill("landflow.prMergedUncommitted", "files", Files(files)), peek("landflow.commit"), stepCommit)
		}
	}
	if len(pf.Conflicts) > 0 {
		ahead := Fill("worktrees.land.conflictAhead", "branch", branch, "landedOn", pf.LandedOn, "files", Files(pf.Conflicts))
		return mk(peek("landflow.conflictTitle"), ahead+"\n\n"+Fill("landflow.conflictNext", "landedOn", pf.LandedOn), peek("landflow.conflicts"), stepLandConflicts)
	}
	if pf.Landed && (pf.Refusal == "" || pf.Refusal == "EMPTY_BRANCH") {
		return mk(peek("landflow.landedTitle"), Fill("landflow.landedBody", "branch", branch, "landedOn", pf.LandedOn), peek("landflow.archive"), stepArchive)
	}
	switch pf.Refusal {
	case "EMPTY_BRANCH_DIRTY_WORKTREE":
		return mk(peek("landflow.commitTitle"), RefusalText(pf, branch), peek("landflow.commit"), stepCommit)
	case "MAIN_CHECKOUT_DIRTY":
		return mk(peek("landflow.baseTitle"), RefusalText(pf, branch), peek("landflow.again"), stepAgain)
	}
	return nil
}

func (m *dialogModel) offerNext(app *state.App, target Target, n next) {
	m.show(ConfirmSpec{
		Key: "land-next", Title: n.title, Body: n.body, Label: n.label,
		OnConfirm: func() error { return nil },
		OnSuccess: func() {
			switch n.step {
			case stepAgain:
				Open(app, target)
			case stepArchive:
				hooks.Archive(app, target.TaskID)
			case stepCommit:
				m.askAgent(app, target.TaskID, "commit")
			case stepLandConflicts:
				m.askAgent(app, target.TaskID, "landConflicts")
			}
		},
	})
}

func (m *dialogModel) askAgent(app *state.App, taskID, kind string) {
	go func() {
		var res struct {
			Prompt string `json:"prompt"`
		}
		err := kit.Call(app, 15*time.Second, "task.prompt", map[string]any{"taskId": taskID, "kind": kind}, &res)
		app.Post(func() {
			if err != nil {
				m.toast(kit.ErrorText(err), true, "", nil)
				return
			}
			if res.Prompt == "" || hooks.Prefill == nil || !hooks.Prefill(app, taskID, res.Prompt) {
				m.toast(i18n.Peek("landflow.noEngine"), true, "", nil)
				return
			}
			m.toast(i18n.Peek("landflow.filled"), false, "", nil)
		})
	}()
}
