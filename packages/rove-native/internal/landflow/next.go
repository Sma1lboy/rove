package landflow

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Hooks struct {
	Prefill func(app *state.App, taskID, text string) bool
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
				m.archive(app, target.TaskID, false)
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
		err := request(app, 15*time.Second, "task.prompt", map[string]any{"taskId": taskID, "kind": kind}, &res)
		app.Post(func() {
			if err != nil {
				m.toast(bridge.ErrorText(err), true, "", nil)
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

func request(app *state.App, timeout time.Duration, op string, args map[string]any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func (m *dialogModel) archive(app *state.App, taskID string, force bool) {
	title, children := taskID, 0
	for _, row := range app.Tasks.Peek() {
		if row.ID == taskID {
			title = row.Name()
		}
		if row.ParentTaskID == taskID && !row.Archived {
			children++
		}
	}
	send := func(extra map[string]any) error {
		args := map[string]any{"taskId": taskID, "archived": true}
		for k, v := range extra {
			args[k] = v
		}
		return request(app, 30*time.Second, "task.archive", args, nil)
	}
	done := func() {
		m.toast(Fill("landflow.archived", "title", title), false, i18n.Peek("landflow.undo"), func() {
			go func() {
				err := request(app, 30*time.Second, "task.archive", map[string]any{"taskId": taskID, "archived": false}, nil)
				app.Post(func() {
					if err != nil {
						m.toast(Fill("landflow.restoreFailed", "error", bridge.ErrorText(err)), true, "", nil)
					}
				})
			}()
		})
	}
	busy := func(promote map[string]any) *Escalation {
		return &Escalation{
			Match: func(err error) bool {
				var api *bridge.APIError
				return errors.As(err, &api) && strings.Contains(api.Code, "TASK_BUSY")
			},
			Title: func(error) string { return i18n.Peek("landflow.busyTitle") },
			Body:  func(error) string { return Fill("landflow.busyBody", "title", title) },
			Label: i18n.Peek("landflow.busyConfirm"),
			Run: func(error) error {
				extra := map[string]any{"force": true}
				for k, v := range promote {
					extra[k] = v
				}
				return send(extra)
			},
		}
	}
	if children > 0 && !force {
		promote := map[string]any{"promote": true}
		m.show(ConfirmSpec{
			Key: "archive", Title: Fill("landflow.childrenTitle", "title", title, "count", strconv.Itoa(children)),
			Body: i18n.Peek("landflow.childrenBody"), Label: i18n.Peek("landflow.childrenPromote"),
			OnConfirm: func() error { return send(promote) }, OnSuccess: done, Escalate: busy(promote),
		})
		return
	}
	go func() {
		err := send(nil)
		app.Post(func() {
			if err == nil {
				done()
				return
			}
			if esc := busy(nil); esc.Match(err) {
				m.show(ConfirmSpec{
					Key: "archive", Title: esc.Title(err), Body: esc.Body(err), Label: esc.Label, Danger: true,
					OnConfirm: func() error { return esc.Run(err) }, OnSuccess: done,
				})
				return
			}
			m.toast(Fill("landflow.archiveFailed", "error", bridge.ErrorText(err)), true, "", nil)
		})
	}()
}
