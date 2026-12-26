package worktrees

import (
	"context"
	"strconv"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type keeps struct {
	Why   string   `json:"why"`
	Files []string `json:"files"`
}

type landProbe struct {
	LandedOn   string   `json:"landedOn"`
	Ahead      int      `json:"ahead"`
	Refusal    string   `json:"refusal"`
	Message    string   `json:"message"`
	Branch     string   `json:"branch"`
	Conflicts  []string `json:"conflicts"`
	DirtyFiles []string `json:"dirtyFiles"`
	Keeps      *keeps   `json:"keeps"`
	Landed     bool     `json:"landed"`
	BaseDir    string   `json:"baseDir"`
	PRs        []any    `json:"prs"`
	Repos      []any    `json:"repos"`
}

func (m *Model) applyLandPreflight(app *state.App, row Row, probe landProbe, err error) {
	branch := row.Branch
	if branch == "" {
		branch = row.Path
	}
	if err != nil {
		m.toast(fill(i18n.Peek("worktrees.land.failed"), "error", errorText(err)), true)
		return
	}
	if len(probe.Conflicts) > 0 {
		m.toast(fill(i18n.Peek("worktrees.land.conflictAhead"),
			"branch", branch, "landedOn", probe.LandedOn, "files", joinFiles(probe.Conflicts)), true)
		return
	}
	if probe.Refusal != "" {
		key := "worktrees.land.refusal." + probe.Refusal
		text := i18n.Peek(key)
		if text == key {
			if probe.Message != "" {
				text = fill(i18n.Peek("worktrees.land.refusal.generic"), "reason", probe.Message)
			} else {
				text = fill(i18n.Peek("worktrees.land.refusal.generic"), "reason", probe.Refusal)
			}
		} else {
			text = fill(text, "branch", branch, "landedOn", probe.LandedOn)
		}
		m.toast(text, true)
		return
	}
	commits := probe.Ahead
	if commits < 1 {
		commits = 1
	}
	landedOn := probe.LandedOn
	if landedOn == "" {
		landedOn = "main"
	}
	commitsText := strconv.Itoa(commits)
	var body string
	danger := true
	if probe.Keeps != nil && probe.Keeps.Why != "" {
		switch probe.Keeps.Why {
		case "ignored":
			body = fill(i18n.Peek("worktrees.land.confirmKeepsIgnored"),
				"branch", branch, "landedOn", landedOn, "commits", commitsText, "files", joinFiles(probe.Keeps.Files))
		case "shared":
			body = fill(i18n.Peek("worktrees.land.confirmKeepsShared"),
				"branch", branch, "landedOn", landedOn, "commits", commitsText)
		default:
			body = fill(i18n.Peek("worktrees.land.confirmKeepsUncommitted"),
				"branch", branch, "landedOn", landedOn, "commits", commitsText, "files", joinFiles(probe.Keeps.Files))
		}
		danger = false
	} else if commits == 1 {
		body = fill(i18n.Peek("worktrees.land.confirmBodyOne"), "branch", branch, "landedOn", landedOn)
	} else {
		body = fill(i18n.Peek("worktrees.land.confirmBody"),
			"branch", branch, "landedOn", landedOn, "commits", commitsText)
	}
	m.confirm.Set(confirmState{
		Active: true,
		Kind:   "land",
		Row:    row,
		Title:  i18n.Peek("worktrees.land.confirmTitle"),
		Body:   body,
		Action: i18n.Peek("worktrees.land.button"),
		Danger: danger,
		Probe:  probe,
	})
}

func (m *Model) land(app *state.App, row Row, probe landProbe) {
	c := m.confirm.Get()
	c.Busy = true
	m.confirm.Set(c)
	m.busy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
		defer cancel()
		var reply struct {
			LandedOn string `json:"landedOn"`
			Commit   string `json:"commit"`
		}
		err := m.request(ctx, "task.land", map[string]any{"taskId": row.TaskID}, &reply)
		m.post(func() {
			m.busy.Set(false)
			if err != nil {
				m.confirm.Set(confirmState{})
				m.toast(fill(i18n.Peek("worktrees.land.failed"), "error", errorText(err)), true)
				return
			}
			m.confirm.Set(confirmState{})
			branch := row.Branch
			if branch == "" {
				branch = row.Path
			}
			landedOn := reply.LandedOn
			if landedOn == "" {
				landedOn = probe.LandedOn
			}
			commit := reply.Commit
			if commit == "" {
				commit = "commit"
			}
			m.toast(fill(i18n.Peek("worktrees.land.done"), "branch", branch, "landedOn", landedOn, "commit", commit), false)
			m.reload(app)
		})
	}()
}

func (m *Model) requestLandPreflight(app *state.App, row Row) {
	if row.TaskID == "" {
		m.toast(i18n.Peek("worktrees.land.noTask"), true)
		return
	}
	if m.busy.Peek() {
		return
	}
	m.busy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		var probe landProbe
		err := m.request(ctx, "task.landPreflight", map[string]any{"taskId": row.TaskID, "prs": true}, &probe)
		m.post(func() {
			m.busy.Set(false)
			m.applyLandPreflight(app, row, probe, err)
		})
	}()
}
