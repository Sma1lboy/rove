package landflow

import (
	"context"
	"errors"
	"path/filepath"
	"rove-native/internal/archiveflow"
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type Target struct {
	TaskID       string
	Branch       string
	Notes        []string
	ConfirmLabel string
	OnLanded     func()
	OnMerged     func(dialogOpen func() bool) error
	Escalate     *Escalation
}

const slowProbe = 400 * time.Millisecond

func Probe(ctx context.Context, app *state.App, taskID string) (Preflight, error) {
	var pf Preflight
	err := app.Client.Request(ctx, "task.landPreflight", map[string]any{"taskId": taskID, "prs": true}, &pf)
	return pf, err
}

func Land(ctx context.Context, app *state.App, taskID string) (LandReply, error) {
	var reply LandReply
	err := app.Client.Request(ctx, "task.land", map[string]any{"taskId": taskID}, &reply)
	return reply, err
}

func rowOf(app *state.App, taskID string) bridge.TaskRow {
	for _, row := range app.Tasks.Peek() {
		if row.ID == taskID {
			return row
		}
	}
	return bridge.TaskRow{ID: taskID}
}

func codeHost(row bridge.TaskRow) string {
	if row.Machine != nil {
		return row.Machine.Label
	}
	return row.WorkspaceOn
}

func Open(app *state.App, target Target) {
	m := modelFor(app)
	if strings.TrimSpace(target.TaskID) == "" {
		m.toast(i18n.Peek("worktrees.land.noTask"), true, "", nil)
		return
	}
	if m.asking == target.TaskID {
		return
	}
	m.asking = target.TaskID
	host := codeHost(rowOf(app, target.TaskID))
	start := m.gen.Load()
	waiting := uint64(0)
	finished := false
	timer := time.AfterFunc(slowProbe, func() {
		app.Post(func() {
			if finished || m.gen.Load() != start || m.open.Peek() {
				return
			}
			title := i18n.Peek("worktrees.land.confirmTitle")
			if host != "" {
				title = i18n.Peek("landflow.publishTitle")
			}
			waiting = m.show(ConfirmSpec{Key: "land-wait", Title: title, Body: i18n.Peek("landflow.checking"), Wait: true})
			m.asking = target.TaskID
		})
	})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		pf, err := Probe(ctx, app, target.TaskID)
		cancel()
		app.Post(func() {
			finished = true
			timer.Stop()
			if m.asking != target.TaskID || (waiting != 0 && !m.shows(waiting)) {
				return
			}
			m.asking = ""
			if waiting != 0 {
				m.close()
			}
			m.probed(app, target, host, pf, err)
		})
	}()
}

func (m *dialogModel) probed(app *state.App, target Target, host string, pf Preflight, err error) {
	row := rowOf(app, target.TaskID)
	branch := target.Branch
	if branch == "" {
		branch = row.Branch
	}
	if branch == "" {
		branch = row.Title
	}
	if err != nil {
		var api *bridge.APIError
		if host != "" && errors.As(err, &api) && api.Code == "MACHINE_VERSION_SKEW" {
			m.publish(app, target, branch, host, append([]string{i18n.Peek("landflow.publishPrUnread")}, target.Notes...), nil)
			return
		}
		m.toast(Fill("worktrees.land.failed", "error", kit.ErrorText(err)), true, "", nil)
		return
	}
	if host != "" {
		pf.Conflicts = nil
		switch pf.Refusal {
		case "EMPTY_BRANCH", "EMPTY_BRANCH_DIRTY_WORKTREE", "MISSING_REF":
		default:
			pf.Refusal = ""
		}
	}
	if n := landNext(pf, branch); n != nil {
		m.offerNext(app, target, *n)
		return
	}
	if pf.Refusal != "" {
		m.toast(RefusalText(pf, branch), true, "", nil)
		return
	}
	var notes []string
	unchecked := 0
	if row.Todos != nil {
		for _, todo := range *row.Todos {
			if !todo.Done {
				unchecked++
			}
		}
	}
	if unchecked > 0 {
		notes = append(notes, Fill("landflow.todos", "count", strconv.Itoa(unchecked)))
	}
	if host != "" {
		prs := pf.PRs
		if prs == nil && row.PR != nil && (row.PR.Lifecycle == "open" || row.PR.Lifecycle == "ready_to_merge") {
			number := 0
			if row.PR.Number != nil {
				number = *row.PR.Number
			}
			prs = []PR{{State: "open", Number: number}}
		}
		if pf.PRs == nil && len(prs) == 0 {
			notes = append(notes, i18n.Peek("landflow.publishPrUnread"))
		}
		m.publish(app, target, branch, host, append(notes, target.Notes...), prs)
		return
	}
	m.confirmLand(app, target, branch, pf, append(notes, target.Notes...))
}

func landRemoves(pf Preflight) bool {
	if len(pf.Repos) > 1 {
		for _, repo := range pf.Repos {
			if repo.Status == "ready" && repo.Keeps == nil {
				return true
			}
		}
		return false
	}
	return pf.Keeps == nil
}

func (m *dialogModel) confirmLand(app *state.App, target Target, branch string, pf Preflight, notes []string) {
	label := target.ConfirmLabel
	if label == "" {
		label = i18n.Peek("worktrees.land.button")
	}
	var reply LandReply
	var gen uint64
	gen = m.show(ConfirmSpec{
		Key: "land", Title: i18n.Peek("worktrees.land.confirmTitle"), Label: label,
		Danger: landRemoves(pf), Body: ConfirmText(pf, branch, notes...), Escalate: target.Escalate,
		OnConfirm: func() error {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			res, err := Land(ctx, app, target.TaskID)
			if err != nil {
				return err
			}
			reply = res
			if res.Published == nil && target.OnMerged != nil {
				if err := target.OnMerged(func() bool { return m.shows(gen) }); err != nil {
					return &postError{err}
				}
			}
			return nil
		},
		OnSuccess: func() {
			if reply.Published != nil {
				m.publishedToast(branch, codeHost(rowOf(app, target.TaskID)), *reply.Published)
			} else {
				m.landedToast(app, target.TaskID, branch, pf, reply)
			}
			if target.OnLanded != nil {
				target.OnLanded()
			}
		},
	})
}

func (m *dialogModel) landedToast(app *state.App, taskID, branch string, pf Preflight, res LandReply) {
	done := LandedText(res, branch)
	if res.Worktree != nil && !res.Worktree.Removed {
		reason := res.Worktree.Reason
		if reason == "" {
			reason = "?"
		}
		var label string
		var run func()
		if pf.Keeps != nil && pf.Keeps.Why == "uncommitted" {
			label, run = i18n.Peek("landflow.commit"), func() { m.askAgent(app, taskID, "commit") }
		}
		m.toast(done+"\n"+keptText(pf, reason), false, label, run)
		return
	}
	m.toast(done, false, i18n.Peek("landflow.archive"), func() { archiveflow.Request(app, []string{taskID}, nil) })
}

func (m *dialogModel) publishedToast(branch, host string, p Published) {
	switch {
	case p.Repos != nil:
		lines, failed := PublishedText(p.Repos)
		m.toast(strings.Join(lines, "\n"), failed, "", nil)
	case p.OthersUnread:
		tail := p.PrURL
		if tail == "" {
			tail = firstLine(p.PrError)
		}
		msg := Fill("landflow.publishedOthersUnread", "branch", branch, "host", host)
		if tail != "" {
			msg += "\n" + tail
		}
		m.toast(msg, true, "", nil)
	case p.PrURL != "":
		m.toast(Fill("landflow.publishedPr", "branch", branch, "url", p.PrURL), false, "", nil)
	default:
		m.toast(Fill("landflow.publishedNoPr", "branch", branch, "reason", firstLine(p.PrError)), true, "", nil)
	}
}

func (m *dialogModel) publish(app *state.App, target Target, branch, host string, notes []string, prs []PR) {
	row := rowOf(app, target.TaskID)
	repo := ""
	if row.Repo != "" {
		repo = filepath.Base(row.Repo)
	}
	count := 1 + row.ExtraRepoCount
	open := count == 1 && len(prs) == 1 && prs[0].State == "open"
	var body, label string
	switch {
	case open:
		number := "?"
		if prs[0].Number > 0 {
			number = strconv.Itoa(prs[0].Number)
		}
		body = Fill("landflow.publishOpenBody", "branch", branch, "repo", repo, "host", host, "number", number)
		label = i18n.Peek("landflow.publishOpenButton")
	default:
		body = Fill("landflow.publishBody", "branch", branch, "repo", repo, "host", host)
		if count > 1 {
			body = Fill("landflow.publishReposBody", "count", strconv.Itoa(count), "host", host)
		}
		for _, pr := range prs {
			body += "\n\n" + prText(pr)
		}
		label = i18n.Peek("landflow.publishButton")
	}
	if len(notes) > 0 {
		body += "\n\n" + strings.Join(notes, "\n\n")
	}
	var reply LandReply
	m.show(ConfirmSpec{
		Key: "publish", Title: i18n.Peek("landflow.publishTitle"), Label: label, Body: body,
		OnConfirm: func() error {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			res, err := Land(ctx, app, target.TaskID)
			reply = res
			return err
		},
		OnSuccess: func() {
			if reply.Published != nil {
				m.publishedToast(branch, host, *reply.Published)
			}
			if target.OnLanded != nil {
				target.OnLanded()
			}
		},
	})
}
