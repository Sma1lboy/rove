package shell

import (
	"slices"
	"strings"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func chatsAsBot(task state.Task) bool {
	return task.Connector == "bot" || task.Connector == "bot-chat"
}

func ownProject(task state.Task) bool {
	return !chatsAsBot(task) && !(task.Kind == "dir" && task.NoProject)
}

func pathParts(path string) []string {
	return strings.FieldsFunc(path, func(r rune) bool { return r == '/' })
}

func pathTail(path string, depth int) string {
	parts := pathParts(path)
	return strings.Join(parts[max(len(parts)-depth, 0):], "/")
}

func repoFolder(repo string) string {
	if tail := pathTail(repo, 1); tail != "" {
		return tail
	}
	return repo
}

func projectName(task state.Task) string {
	if chatsAsBot(task) {
		return i18n.T("bots.group")
	}
	return repoFolder(task.Repo)
}

func ownerAndName(repoID string) string {
	if repoID == "" || strings.HasPrefix(repoID, "root:") {
		return ""
	}
	return pathTail(repoID, 2)
}

func projectKey(task state.Task) string {
	if task.RepoID != "" {
		return task.RepoID
	}
	machine := ""
	if task.Machine != nil {
		machine = task.Machine.ID
	}
	return machine + "\x00" + task.Repo
}

func projectNamer(tasks []state.Task) func(state.Task) string {
	projects := map[string]state.Task{}
	for _, task := range tasks {
		if _, seen := projects[projectKey(task)]; !seen && ownProject(task) {
			projects[projectKey(task)] = task
		}
	}
	return func(task state.Task) string {
		if !ownProject(task) {
			return projectName(task)
		}
		key := projectKey(task)
		if first, ok := projects[key]; ok {
			task = first
		}
		var others []state.Task
		for otherKey, other := range projects {
			if otherKey != key && repoFolder(other.Repo) == repoFolder(task.Repo) {
				others = append(others, other)
			}
		}
		return projectLabel(task, others)
	}
}

func projectLabel(task state.Task, others []state.Task) string {
	if len(others) == 0 {
		return repoFolder(task.Repo)
	}
	if name := ownerAndName(task.RepoID); name != "" {
		if slices.ContainsFunc(others, func(other state.Task) bool {
			return other.RepoID != task.RepoID && ownerAndName(other.RepoID) == name
		}) {
			return task.RepoID
		}
		return name
	}
	others = slices.DeleteFunc(others, func(other state.Task) bool { return other.Repo == task.Repo })
	if len(others) == 0 {
		return repoFolder(task.Repo)
	}
	depth := 2
	for depth < len(pathParts(task.Repo)) && slices.ContainsFunc(others, func(other state.Task) bool {
		return pathTail(other.Repo, depth) == pathTail(task.Repo, depth)
	}) {
		depth++
	}
	return pathTail(task.Repo, depth)
}
