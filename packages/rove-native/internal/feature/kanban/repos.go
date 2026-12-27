package kanban

import (
	"slices"
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

func codeRepo(t bridge.TaskRow) bool {
	return !(t.Kind == "dir" && t.NoProject) && t.Connector != "bot" && t.Connector != "bot-chat"
}

func repoKey(repo string) string {
	if rest, ok := strings.CutPrefix(repo, "/private/"); ok {
		repo = "/" + rest
	}
	return strings.TrimRight(repo, "/")
}

func mergeRepos(lists ...[]string) []string {
	seen := map[string]bool{}
	var out []string
	for _, list := range lists {
		for _, repo := range list {
			repo = strings.TrimSpace(repo)
			if repo == "" || strings.HasPrefix(repo, "ssh://") || seen[repoKey(repo)] {
				continue
			}
			seen[repoKey(repo)] = true
			out = append(out, repo)
		}
	}
	return out
}

func taskRepos(app *state.App) []string {
	var out []string
	for _, t := range app.Tasks.Peek() {
		if codeRepo(t) {
			out = append(out, t.Repo)
		}
	}
	return mergeRepos(out)
}

func selectedRepo(app *state.App) string {
	id := app.Selected.Peek()
	for _, t := range app.Tasks.Peek() {
		if t.ID == id {
			return t.Repo
		}
	}
	return ""
}

func repoIndex(repos []string, repo string) int {
	if repo == "" {
		return -1
	}
	return slices.IndexFunc(repos, func(r string) bool { return repoKey(r) == repoKey(repo) })
}

func pathParts(path string) []string {
	return strings.FieldsFunc(path, func(r rune) bool { return r == '/' })
}

func pathTail(path string, depth int) string {
	parts := pathParts(path)
	if len(parts) == 0 {
		return path
	}
	return strings.Join(parts[max(0, len(parts)-depth):], "/")
}

func projectLabel(repo string, repos []string) string {
	base := pathTail(repo, 1)
	var same []string
	for _, r := range repos {
		if r != repo && pathTail(r, 1) == base {
			same = append(same, r)
		}
	}
	if len(same) == 0 {
		return base
	}
	depth := 2
	for depth < len(pathParts(repo)) && slices.ContainsFunc(same, func(o string) bool { return pathTail(o, depth) == pathTail(repo, depth) }) {
		depth++
	}
	return pathTail(repo, depth)
}
