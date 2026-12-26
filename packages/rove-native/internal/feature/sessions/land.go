package sessions

import (
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type landKeeps struct {
	Why   string   `json:"why"`
	Files []string `json:"files"`
}

type landPR struct {
	Number     *int   `json:"number"`
	State      string `json:"state"`
	NewCommits *int   `json:"newCommits"`
	Base       string `json:"base"`
	Repo       string `json:"repo"`
	Reason     string `json:"reason"`
}

type landRepo struct {
	Name     string     `json:"name"`
	Status   string     `json:"status"`
	LandedOn string     `json:"landedOn"`
	Branch   string     `json:"branch"`
	Ahead    *int       `json:"ahead"`
	Keeps    *landKeeps `json:"keeps"`
}

type landProbe struct {
	LandedOn   string     `json:"landedOn"`
	Ahead      *int       `json:"ahead"`
	Refusal    string     `json:"refusal"`
	Message    string     `json:"message"`
	Landed     bool       `json:"landed"`
	Branch     string     `json:"branch"`
	BaseDir    string     `json:"baseDir"`
	DirtyFiles []string   `json:"dirtyFiles"`
	Conflicts  []string   `json:"conflicts"`
	Repos      []landRepo `json:"repos"`
	PRs        []landPR   `json:"prs"`
	Keeps      *landKeeps `json:"keeps"`
}

type publishedRepo struct {
	Name      string `json:"name"`
	PRURL     string `json:"prUrl"`
	PRError   string `json:"prError"`
	Error     string `json:"error"`
	Unchanged bool   `json:"unchanged"`
}

type landReply struct {
	LandedOn string `json:"landedOn"`
	Commit   string `json:"commit"`
	Repos    []struct {
		Name   string `json:"name"`
		Status string `json:"status"`
	} `json:"repos"`
	Worktree *struct {
		Removed bool   `json:"removed"`
		Reason  string `json:"reason"`
	} `json:"worktree"`
	Published *struct {
		PRURL        string          `json:"prUrl"`
		PRError      string          `json:"prError"`
		Repos        []publishedRepo `json:"repos"`
		OthersUnread bool            `json:"othersUnread"`
	} `json:"published"`
}

const landWait = 400 * time.Millisecond

var landing sync.Map

func num(n *int) string {
	if n == nil {
		return "?"
	}
	return strconv.Itoa(*n)
}

func landFiles(files []string) string {
	const most = 6
	if len(files) == 0 {
		return "?"
	}
	if more := len(files) - most; more > 0 {
		return strings.Join(files[:most], ", ") + " +" + strconv.Itoa(more)
	}
	return strings.Join(files, ", ")
}

func codeHost(t state.Task) string {
	if t.Machine != nil && t.Machine.Label != "" {
		return t.Machine.Label
	}
	return t.WorkspaceOn
}

func landMergeText(probe landProbe, branch string) string {
	if len(probe.Repos) > 1 {
		var parts []string
		for _, r := range probe.Repos {
			if r.Status != "ready" {
				continue
			}
			own := r.Branch
			if own == "" {
				own = branch
			}
			parts = append(parts, r.Name+": "+landMergeText(landProbe{LandedOn: r.LandedOn, Ahead: r.Ahead, Keeps: r.Keeps}, own))
		}
		return strings.Join(parts, "\n\n")
	}
	kv := []string{"branch", branch, "landedOn", probe.LandedOn, "commits", num(probe.Ahead)}
	if k := probe.Keeps; k != nil {
		key := map[string]string{"uncommitted": "sessions.landKeepsUncommitted", "ignored": "sessions.landKeepsIgnored", "shared": "sessions.landKeepsShared"}[k.Why]
		return fill(key, append(kv, "files", landFiles(k.Files))...)
	}
	if probe.Ahead != nil && *probe.Ahead == 1 {
		return fill("sessions.landBodyOne", kv...)
	}
	return fill("sessions.landBody", kv...)
}

func landPRText(pr landPR) string {
	prefix := ""
	if pr.Repo != "" {
		prefix = pr.Repo + ": "
	}
	switch {
	case pr.State == "open":
		return prefix + fill("sessions.prOpen", "number", num(pr.Number))
	case pr.State == "unread":
		key := "sessions.prUnread"
		switch pr.Reason {
		case "missing-binary":
			key = "sessions.prUnreadNoGh"
		case "auth":
			key = "sessions.prUnreadAuth"
		}
		return prefix + i18n.Peek(key)
	case pr.NewCommits == nil:
		base := pr.Base
		if base == "" {
			base = "?"
		}
		return prefix + fill("sessions.prMerged", "number", num(pr.Number), "base", base)
	}
	return prefix + fill("sessions.prMergedSince", "number", num(pr.Number), "count", num(pr.NewCommits))
}

func landRefusalText(probe landProbe, branch string) string {
	if probe.Refusal == "MAIN_CHECKOUT_DIRTY" {
		if len(probe.DirtyFiles) > 0 && probe.BaseDir != "" {
			return fill("sessions.dirtyBaseAt", "dir", probe.BaseDir, "files", landFiles(probe.DirtyFiles))
		}
		return i18n.Peek("sessions.dirtyBase")
	}
	if probe.Branch != "" {
		branch = probe.Branch
	}
	key := "sessions.refusal" + probe.Refusal
	if text := fill(key, "branch", branch, "landedOn", probe.LandedOn, "files", landFiles(probe.DirtyFiles)); text != key {
		return text
	}
	message := probe.Message
	if message == "" {
		message = probe.Refusal
	}
	return fill("sessions.landFailed", "error", message)
}

type landStep struct {
	title, body, label, step string
}

// landNext is the step to take first when the branch cannot simply be merged.
func landNext(probe landProbe, branch string) *landStep {
	if len(probe.Repos) <= 1 {
		for _, pr := range probe.PRs {
			if pr.NewCommits == nil || *pr.NewCommits != 0 {
				continue
			}
			title := i18n.Peek("sessions.prMergedTitle")
			body := fill("sessions.prMergedNothing", "number", num(pr.Number))
			var files []string
			if probe.Refusal == "EMPTY_BRANCH_DIRTY_WORKTREE" {
				files = probe.DirtyFiles
			} else if probe.Keeps != nil && probe.Keeps.Why == "uncommitted" {
				files = probe.Keeps.Files
			}
			if files == nil {
				return &landStep{title, body, i18n.Peek("sessions.stripArchive"), "archive"}
			}
			body += "\n\n" + fill("sessions.prMergedUncommitted", "files", landFiles(files))
			return &landStep{title, body, i18n.Peek("sessions.stripCommit"), "commit"}
		}
	}
	if probe.Conflicts != nil {
		body := fill("sessions.conflictAhead", "branch", branch, "landedOn", probe.LandedOn, "files", landFiles(probe.Conflicts)) +
			"\n\n" + fill("sessions.conflictNext", "landedOn", probe.LandedOn)
		return &landStep{i18n.Peek("sessions.conflictTitle"), body, i18n.Peek("sessions.stripConflicts"), "landConflicts"}
	}
	if probe.Landed && (probe.Refusal == "" || probe.Refusal == "EMPTY_BRANCH") {
		body := fill("sessions.landedBody", "branch", branch, "landedOn", probe.LandedOn)
		return &landStep{i18n.Peek("sessions.landedTitle"), body, i18n.Peek("sessions.stripArchive"), "archive"}
	}
	switch probe.Refusal {
	case "EMPTY_BRANCH_DIRTY_WORKTREE":
		return &landStep{i18n.Peek("sessions.commitTitle"), landRefusalText(probe, branch), i18n.Peek("sessions.stripCommit"), "commit"}
	case "MAIN_CHECKOUT_DIRTY":
		return &landStep{i18n.Peek("sessions.baseTitle"), landRefusalText(probe, branch), i18n.Peek("sessions.again"), "again"}
	}
	return nil
}

func landError(err error) string {
	msg := errorText(err)
	code := errorCode(err)
	if code == "" {
		code = msg
	}
	if strings.Contains(code, "LAND_CONFLICT") {
		return fill("sessions.landConflict", "files", msg)
	}
	if strings.Contains(code, "MAIN_CHECKOUT_DIRTY") {
		return i18n.Peek("sessions.dirtyBase")
	}
	return fill("sessions.landFailed", "error", msg)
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
	title := i18n.Peek("sessions.landTitle")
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
			ask(app, confirmReq{title: title, body: i18n.Peek("sessions.checking")})
			wait = d.req.Peek()
		})
	})
	go func() {
		var probe landProbe
		err := call(app, 60*time.Second, "task.landPreflight", map[string]any{"taskId": id, "prs": true}, &probe)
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
				if host != "" && errorCode(err) == "MACHINE_VERSION_SKEW" {
					publish(app, task, host, nil, []string{i18n.Peek("sessions.publishPrUnread")})
					return
				}
				toast(app, "error", fill("sessions.landFailed", "error", errorText(err)))
				return
			}
			offerLand(app, task, host, probe)
		})
	}()
}

func offerLand(app *state.App, task state.Task, host string, probe landProbe) {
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
		toast(app, "error", landRefusalText(probe, branch))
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
	body := []string{landMergeText(probe, branch)}
	for _, pr := range probe.PRs {
		body = append(body, landPRText(pr))
	}
	removes := probe.Keeps == nil
	if len(probe.Repos) > 1 {
		removes = false
		for _, r := range probe.Repos {
			removes = removes || r.Status == "ready" && r.Keeps == nil
		}
	}
	ask(app, confirmReq{
		title:   i18n.Peek("sessions.landTitle"),
		body:    strings.Join(body, "\n\n"),
		ok:      i18n.Peek("sessions.landButton"),
		danger:  removes,
		errText: landError,
		run: func(bool) error {
			var reply landReply
			if err := call(app, 180*time.Second, "task.land", map[string]any{"taskId": task.ID}, &reply); err != nil {
				return err
			}
			app.Post(func() { landedToast(app, task, branch, probe, reply) })
			return nil
		},
	})
}

func publish(app *state.App, task state.Task, host string, prs []landPR, notes []string) {
	branch := task.Branch
	if branch == "" {
		branch = task.Title
	}
	kv := []string{"branch", branch, "repo", filepath.Base(task.Repo), "host", host}
	body := []string{fill("sessions.publishBody", kv...)}
	ok := i18n.Peek("sessions.publishButton")
	if len(prs) == 1 && prs[0].State == "open" {
		body = []string{fill("sessions.publishOpenBody", append(kv, "number", num(prs[0].Number))...)}
		ok = i18n.Peek("sessions.publishOpenButton")
	} else {
		for _, pr := range prs {
			body = append(body, landPRText(pr))
		}
	}
	ask(app, confirmReq{
		title: i18n.Peek("sessions.publishTitle"),
		body:  strings.Join(append(body, notes...), "\n\n"),
		ok:    ok,
		run: func(bool) error {
			var reply landReply
			if err := call(app, 180*time.Second, "task.land", map[string]any{"taskId": task.ID}, &reply); err != nil {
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

func publishedToast(app *state.App, branch, host string, reply landReply) {
	p := reply.Published
	switch {
	case p != nil && p.Repos != nil:
		pushed, kind := 0, ""
		var lines []string
		for _, r := range p.Repos {
			switch {
			case r.Unchanged:
				lines = append(lines, fill("sessions.publishedRepoSame", "name", r.Name))
			case r.PRURL != "":
				pushed++
				lines = append(lines, fill("sessions.publishedRepoPr", "name", r.Name, "url", r.PRURL))
			case r.Error != "":
				kind = "error"
				lines = append(lines, fill("sessions.publishedRepoFailed", "name", r.Name, "reason", firstLine(r.Error)))
			default:
				pushed++
				kind = "error"
				lines = append(lines, fill("sessions.publishedRepoNoPr", "name", r.Name, "reason", firstLine(r.PRError)))
			}
		}
		head := fill("sessions.publishedRepos", "pushed", strconv.Itoa(pushed), "count", strconv.Itoa(len(p.Repos)))
		toast(app, kind, strings.Join(append([]string{head}, lines...), "\n"))
	case p != nil && p.OthersUnread:
		detail := p.PRURL
		if detail == "" {
			detail = firstLine(p.PRError)
		}
		toast(app, "error", fill("sessions.publishedOthersUnread", "branch", branch, "host", host)+"\n"+detail)
	case p != nil && p.PRURL != "":
		toast(app, "", fill("sessions.publishedPr", "branch", branch, "url", p.PRURL))
	case p != nil:
		toast(app, "error", fill("sessions.publishedNoPr", "branch", branch, "reason", firstLine(p.PRError)))
	}
}

func landedToast(app *state.App, task state.Task, branch string, probe landProbe, reply landReply) {
	app.RefreshTasks()
	if reply.Published != nil {
		publishedToast(app, branch, codeHost(task), reply)
		return
	}
	var names []string
	for _, r := range reply.Repos {
		if r.Status == "landed" {
			names = append(names, r.Name)
		}
	}
	commit := reply.Commit
	if len(commit) > 8 {
		commit = commit[:8]
	}
	text := fill("sessions.done", "branch", branch, "landedOn", reply.LandedOn, "commit", commit)
	if len(names) > 1 {
		text = fill("sessions.doneRepos", "count", strconv.Itoa(len(names)), "names", strings.Join(names, ", "))
	}
	t := ui.Toast{ID: "sessions-landed-" + task.ID, Title: text, Timeout: 8 * time.Second}
	if w := reply.Worktree; w != nil && !w.Removed {
		reason := w.Reason
		if reason == "" {
			reason = "?"
		}
		kept := fill("sessions.worktreeKept", "reason", reason)
		if k := probe.Keeps; k != nil && len(probe.Repos) <= 1 {
			key := map[string]string{"uncommitted": "sessions.keptUncommitted", "ignored": "sessions.keptIgnored", "shared": "sessions.keptShared"}[k.Why]
			kept = fill(key, "files", landFiles(k.Files))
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
	toastWith(app, t)
}
