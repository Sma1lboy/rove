package sessions

import (
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

const landWait = 400 * time.Millisecond

var landing sync.Map

func codeHost(t state.Task) string {
	if t.Machine != nil && t.Machine.Label != "" {
		return t.Machine.Label
	}
	return t.WorkspaceOn
}

type landStep struct {
	title, body, label, step string
}

// landNext is the step to take first when the branch cannot simply be merged.
func landNext(probe landflow.Preflight, branch string) *landStep {
	if len(probe.Repos) <= 1 {
		for _, pr := range probe.PRs {
			if pr.NewCommits == nil || *pr.NewCommits != 0 {
				continue
			}
			title := i18n.Peek("sessions.prMergedTitle")
			body := fill("sessions.prMergedNothing", "number", strconv.Itoa(pr.Number))
			var files []string
			if probe.Refusal == "EMPTY_BRANCH_DIRTY_WORKTREE" {
				files = probe.DirtyFiles
			} else if probe.Keeps != nil && probe.Keeps.Why == "uncommitted" {
				files = probe.Keeps.Files
			}
			if files == nil {
				return &landStep{title, body, i18n.Peek("sessions.stripArchive"), "archive"}
			}
			body += "\n\n" + fill("sessions.prMergedUncommitted", "files", landflow.Files(files))
			return &landStep{title, body, i18n.Peek("sessions.stripCommit"), "commit"}
		}
	}
	if probe.Conflicts != nil {
		body := landflow.Fill("worktrees.land.conflictAhead", "branch", branch, "landedOn", probe.LandedOn, "files", landflow.Files(probe.Conflicts)) +
			"\n\n" + fill("sessions.conflictNext", "landedOn", probe.LandedOn)
		return &landStep{i18n.Peek("sessions.conflictTitle"), body, i18n.Peek("sessions.stripConflicts"), "landConflicts"}
	}
	if probe.Landed && (probe.Refusal == "" || probe.Refusal == "EMPTY_BRANCH") {
		body := fill("sessions.landedBody", "branch", branch, "landedOn", probe.LandedOn)
		return &landStep{i18n.Peek("sessions.landedTitle"), body, i18n.Peek("sessions.stripArchive"), "archive"}
	}
	switch probe.Refusal {
	case "EMPTY_BRANCH_DIRTY_WORKTREE":
		return &landStep{i18n.Peek("sessions.commitTitle"), landflow.RefusalText(probe, branch), i18n.Peek("sessions.stripCommit"), "commit"}
	case "MAIN_CHECKOUT_DIRTY":
		return &landStep{i18n.Peek("sessions.baseTitle"), landflow.RefusalText(probe, branch), i18n.Peek("sessions.again"), "again"}
	}
	return nil
}

// Land reads the branch first and only writes after the person confirms.
func Land(app *state.App, id string) {
	task, ok := findTask(app, id)
	if !ok {
		return
	}
	if _, busy := landing.LoadOrStore(id, true); busy {
		return
	}
	host := codeHost(task)
	title := i18n.Peek("worktrees.land.confirmTitle")
	if host != "" {
		title = i18n.Peek("sessions.publishTitle")
	}
	d := confirmFor(app)
	var wait *confirmReq
	done := false
	timer := time.AfterFunc(landWait, func() {
		app.Post(func() {
			if done || d.open.Peek() {
				return
			}
			ask(app, confirmReq{title: title, body: i18n.Peek("worktrees.land.checking")})
			wait = d.req.Peek()
		})
	})
	go func() {
		var probe landflow.Preflight
		err := kit.Call(app, 60*time.Second, "task.landPreflight", map[string]any{"taskId": id, "prs": true}, &probe)
		app.Post(func() {
			done = true
			timer.Stop()
			landing.Delete(id)
			if wait != nil {
				if d.req.Peek() != wait || !d.open.Peek() {
					return
				}
				d.open.Set(false)
			}
			if err != nil {
				if host != "" && kit.ErrorCode(err) == "MACHINE_VERSION_SKEW" {
					publish(app, task, host, nil, []string{i18n.Peek("sessions.publishPrUnread")})
					return
				}
				toast(app, "error", landflow.ErrorText(err))
				return
			}
			offerLand(app, task, host, probe)
		})
	}()
}

func offerLand(app *state.App, task state.Task, host string, probe landflow.Preflight) {
	branch := task.Branch
	if branch == "" {
		branch = task.Title
	}
	if host != "" {
		probe.Conflicts = nil
		switch probe.Refusal {
		case "EMPTY_BRANCH", "EMPTY_BRANCH_DIRTY_WORKTREE", "MISSING_REF":
		default:
			probe.Refusal = ""
		}
	}
	if next := landNext(probe, branch); next != nil {
		ask(app, confirmReq{title: next.title, body: next.body, ok: next.label, run: func(bool) error {
			app.Post(func() {
				switch next.step {
				case "again":
					Land(app, task.ID)
				case "archive":
					Archive(app, task.ID)
				default:
					askAgent(app, task.ID, next.step)
				}
			})
			return nil
		}})
		return
	}
	if probe.Refusal != "" {
		toast(app, "error", landflow.RefusalText(probe, branch))
		return
	}
	if host != "" {
		var notes []string
		if probe.PRs == nil {
			notes = []string{i18n.Peek("sessions.publishPrUnread")}
		}
		publish(app, task, host, probe.PRs, notes)
		return
	}
	removes := probe.Keeps == nil
	if len(probe.Repos) > 1 {
		removes = false
		for _, r := range probe.Repos {
			removes = removes || r.Status == "ready" && r.Keeps == nil
		}
	}
	ask(app, confirmReq{
		title:   i18n.Peek("worktrees.land.confirmTitle"),
		body:    landflow.ConfirmText(probe, branch),
		ok:      i18n.Peek("worktrees.land.button"),
		danger:  removes,
		errText: landflow.ErrorText,
		run: func(bool) error {
			var reply landflow.LandReply
			if err := kit.Call(app, 180*time.Second, "task.land", map[string]any{"taskId": task.ID}, &reply); err != nil {
				return err
			}
			app.Post(func() { landedToast(app, task, branch, probe, reply) })
			return nil
		},
	})
}

func publish(app *state.App, task state.Task, host string, prs []landflow.PR, notes []string) {
	branch := task.Branch
	if branch == "" {
		branch = task.Title
	}
	kv := []string{"branch", branch, "repo", filepath.Base(task.Repo), "host", host}
	body := []string{fill("sessions.publishBody", kv...)}
	ok := i18n.Peek("sessions.publishButton")
	if len(prs) == 1 && prs[0].State == "open" {
		body = []string{fill("sessions.publishOpenBody", append(kv, "number", strconv.Itoa(prs[0].Number))...)}
		ok = i18n.Peek("sessions.publishOpenButton")
	} else {
		if extra := landflow.ConfirmText(landflow.Preflight{PRs: prs}, branch); len(prs) > 0 {
			if _, rest, ok := strings.Cut(extra, "\n\n"); ok {
				body = append(body, rest)
			}
		}
	}
	ask(app, confirmReq{
		title: i18n.Peek("sessions.publishTitle"),
		body:  strings.Join(append(body, notes...), "\n\n"),
		ok:    ok,
		run: func(bool) error {
			var reply landflow.LandReply
			if err := kit.Call(app, 180*time.Second, "task.land", map[string]any{"taskId": task.ID}, &reply); err != nil {
				return err
			}
			app.Post(func() { publishedToast(app, branch, host, reply) })
			return nil
		},
	})
}

func firstLine(text string) string {
	line, _, _ := strings.Cut(text, "\n")
	return line
}

func publishedToast(app *state.App, branch, host string, reply landflow.LandReply) {
	p := reply.Published
	switch {
	case p != nil && p.Repos != nil:
		pushed, kind := 0, ""
		var lines []string
		for _, r := range p.Repos {
			switch {
			case r.Unchanged:
				lines = append(lines, fill("sessions.publishedRepoSame", "name", r.Name))
			case r.PR != nil:
				pushed++
				lines = append(lines, fill("sessions.publishedRepoPr", "name", r.Name, "url", r.PR.URL))
			case r.Error != "":
				kind = "error"
				lines = append(lines, fill("sessions.publishedRepoFailed", "name", r.Name, "reason", firstLine(r.Error)))
			default:
				pushed++
				kind = "error"
				lines = append(lines, fill("sessions.publishedRepoNoPr", "name", r.Name, "reason", firstLine(r.PrError)))
			}
		}
		head := fill("sessions.publishedRepos", "pushed", strconv.Itoa(pushed), "count", strconv.Itoa(len(p.Repos)))
		toast(app, kind, strings.Join(append([]string{head}, lines...), "\n"))
	case p != nil && p.OthersUnread:
		detail := firstLine(p.PrError)
		if p.PrURL != "" {
			detail = p.PrURL
		}
		toast(app, "error", fill("sessions.publishedOthersUnread", "branch", branch, "host", host)+"\n"+detail)
	case p != nil && p.PrURL != "":
		toast(app, "", fill("sessions.publishedPr", "branch", branch, "url", p.PrURL))
	case p != nil:
		toast(app, "error", fill("sessions.publishedNoPr", "branch", branch, "reason", firstLine(p.PrError)))
	}
}

func landedToast(app *state.App, task state.Task, branch string, probe landflow.Preflight, reply landflow.LandReply) {
	app.RefreshTasks()
	if reply.Published != nil {
		publishedToast(app, branch, codeHost(task), reply)
		return
	}
	text := landflow.LandedText(reply, branch)
	t := ui.Toast{ID: "sessions-landed-" + task.ID, Title: text, Timeout: 8 * time.Second}
	if w := reply.Worktree; w != nil && !w.Removed {
		reason := w.Reason
		if reason == "" {
			reason = "?"
		}
		kept := landflow.Fill("worktrees.land.worktreeKept", "reason", reason)
		if k := probe.Keeps; k != nil && len(probe.Repos) <= 1 {
			key := map[string]string{"uncommitted": "worktrees.land.keptUncommitted", "ignored": "worktrees.land.keptIgnored", "shared": "worktrees.land.keptShared"}[k.Why]
			kept = landflow.Fill(key, "files", landflow.Files(k.Files))
			if k.Why == "uncommitted" {
				t.Action = i18n.Peek("sessions.stripCommit")
				t.OnAction = func() { askAgent(app, task.ID, "commit") }
			}
		}
		t.Description = kept
	} else {
		t.Action = i18n.Peek("sessions.stripArchive")
		t.OnAction = func() { Archive(app, task.ID) }
	}
	if c := window(app); c != nil {
		c.AddToast(t)
	}
}
