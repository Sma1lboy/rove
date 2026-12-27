package landflow

import (
	"errors"
	"regexp"
	"strconv"
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func Fill(key string, kv ...string) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func Files(files []string) string {
	if len(files) == 0 {
		return "?"
	}
	const named = 6
	more := len(files) - named
	out := strings.Join(files[:min(len(files), named)], ", ")
	if more > 0 {
		out += " +" + strconv.Itoa(more)
	}
	return out
}

func ConfirmText(pf Preflight, branch string, notes ...string) string {
	parts := []string{mergeText(pf, branch)}
	for _, pr := range pf.PRs {
		if text := prText(pr); text != "" {
			parts = append(parts, text)
		}
	}
	for _, note := range notes {
		if strings.TrimSpace(note) != "" {
			parts = append(parts, note)
		}
	}
	return strings.Join(parts, "\n\n")
}

func mergeText(pf Preflight, branch string) string {
	if len(pf.Repos) > 1 {
		var lines []string
		for _, repo := range pf.Repos {
			if repo.Status != "ready" {
				continue
			}
			b := repo.Branch
			if b == "" {
				b = branch
			}
			nested := Preflight{
				Branch: b, LandedOn: repo.LandedOn, Ahead: repo.Ahead, Keeps: repo.Keeps,
			}
			lines = append(lines, repo.Name+": "+mergeText(nested, b))
		}
		if len(lines) > 0 {
			return strings.Join(lines, "\n\n")
		}
	}
	commits := "?"
	if pf.Ahead > 0 {
		commits = strconv.Itoa(pf.Ahead)
	}
	if pf.Keeps != nil && pf.Keeps.Why != "" {
		key := "worktrees.land.confirmKeepsUncommitted"
		switch pf.Keeps.Why {
		case "ignored":
			key = "worktrees.land.confirmKeepsIgnored"
		case "shared":
			key = "worktrees.land.confirmKeepsShared"
		}
		return Fill(key, "branch", branch, "landedOn", pf.LandedOn, "commits", commits, "files", Files(pf.Keeps.Files))
	}
	if pf.Ahead == 1 {
		return Fill("worktrees.land.confirmBodyOne", "branch", branch, "landedOn", pf.LandedOn)
	}
	return Fill("worktrees.land.confirmBody", "branch", branch, "landedOn", pf.LandedOn, "commits", commits)
}

func prText(pr PR) string {
	number := "?"
	if pr.Number > 0 {
		number = strconv.Itoa(pr.Number)
	}
	var text string
	switch pr.State {
	case "open":
		text = Fill("worktrees.land.prOpen", "number", number)
	case "unread":
		key := "worktrees.land.prUnread"
		if pr.Reason == "missing-binary" {
			key = "worktrees.land.prUnreadNoGh"
		} else if pr.Reason == "auth" {
			key = "worktrees.land.prUnreadAuth"
		}
		text = i18n.Peek(key)
	default:
		if pr.NewCommits == nil {
			text = Fill("worktrees.land.prMerged", "number", number, "base", stringOr(pr.Base, "?"))
		} else {
			text = Fill("worktrees.land.prMergedSince", "number", number, "count", strconv.Itoa(*pr.NewCommits))
		}
	}
	if pr.Repo != "" {
		return pr.Repo + ": " + text
	}
	return text
}

func RefusalText(pf Preflight, branch string) string {
	if pf.Refusal == "MAIN_CHECKOUT_DIRTY" {
		if len(pf.DirtyFiles) > 0 && pf.BaseDir != "" {
			return Fill("worktrees.land.dirtyBaseAt", "dir", pf.BaseDir, "files", Files(pf.DirtyFiles))
		}
		return i18n.Peek("worktrees.land.dirtyBase")
	}
	key := "worktrees.land.refusal." + pf.Refusal
	b := pf.Branch
	if b == "" {
		b = branch
	}
	text := i18n.Peek(key)
	if text == key {
		reason := pf.Message
		if reason == "" {
			reason = pf.Refusal
		}
		return Fill("worktrees.land.failed", "error", reason)
	}
	return Fill(key, "branch", b, "landedOn", pf.LandedOn, "files", Files(pf.DirtyFiles))
}

func ErrorText(err error) string {
	if err == nil {
		return ""
	}
	msg := bridge.ErrorText(err)
	code := msg
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code != "" {
			code = api.Code + ": " + msg
		}
	}
	if strings.Contains(code, "LAND_CONFLICT") {
		return Fill("worktrees.land.conflict", "files", msg)
	}
	if strings.Contains(code, "MAIN_CHECKOUT_DIRTY") {
		return i18n.Peek("worktrees.land.dirtyBase")
	}
	return Fill("worktrees.land.failed", "error", msg)
}

func LandedText(reply LandReply, branch string) string {
	landed := 0
	var names []string
	for _, repo := range reply.Repos {
		if repo.Status == "landed" {
			landed++
			names = append(names, repo.Name)
		}
	}
	if landed > 1 {
		return Fill("worktrees.land.doneRepos", "count", strconv.Itoa(landed), "names", strings.Join(names, ", "))
	}
	commit := reply.Commit
	if len(commit) > 8 {
		commit = commit[:8]
	}
	if commit == "" {
		commit = "commit"
	}
	on := reply.LandedOn
	if on == "" {
		on = "main"
	}
	return Fill("worktrees.land.done", "branch", branch, "landedOn", on, "commit", commit)
}

func stringOr(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

func keptText(pf Preflight, reason string) string {
	if pf.Keeps == nil || len(pf.Repos) > 1 {
		return Fill("worktrees.land.worktreeKept", "reason", reason)
	}
	switch pf.Keeps.Why {
	case "ignored":
		return Fill("worktrees.land.keptIgnored", "files", Files(pf.Keeps.Files))
	case "shared":
		return i18n.Peek("worktrees.land.keptShared")
	default:
		return Fill("worktrees.land.keptUncommitted", "files", Files(pf.Keeps.Files))
	}
}

func PublishedText(repos []PublishedRepo) (lines []string, failed bool) {
	pushed := 0
	for _, r := range repos {
		if r.Pushed {
			pushed++
		}
		var line string
		switch {
		case r.Unchanged:
			line = Fill("landflow.publishedRepoSame", "name", r.Name)
		case !r.Pushed:
			line = Fill("landflow.publishedRepoFailed", "name", r.Name, "reason", reasonLine(r.Error))
		case r.PR != nil:
			line = Fill("landflow.publishedRepoPr", "name", r.Name, "url", r.PR.URL)
		default:
			line = Fill("landflow.publishedRepoNoPr", "name", r.Name, "reason", reasonLine(r.PrError))
		}
		lines = append(lines, line)
		if !r.Unchanged && r.PR == nil {
			failed = true
		}
	}
	summary := Fill("landflow.publishedRepos", "pushed", strconv.Itoa(pushed), "count", strconv.Itoa(len(repos)))
	return append([]string{summary}, lines...), failed
}

var whyLine = regexp.MustCompile(`(?i)rejected|denied|fatal:|error:`)

func reasonLine(text string) string {
	var lines []string
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			lines = append(lines, line)
		}
	}
	for _, line := range lines {
		if whyLine.MatchString(line) {
			return line
		}
	}
	if len(lines) > 0 {
		return lines[0]
	}
	return "?"
}

func firstLine(text string) string {
	line, _, _ := strings.Cut(text, "\n")
	return line
}
