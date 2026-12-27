package newsession

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

var windowsPath = regexp.MustCompile(`^(?:[A-Za-z]:(?:[\\/]|$)|\\\\)`)

var sepRe = regexp.MustCompile(`[\\/]`)

func isWindowsPath(path string) bool {
	return windowsPath.MatchString(path)
}

func lastSeparator(path string) int {
	if isWindowsPath(path) || strings.HasPrefix(path, `~\`) {
		return max(strings.LastIndex(path, "/"), strings.LastIndex(path, `\`))
	}
	return strings.LastIndex(path, "/")
}

func splitRepoRow(path string) (base, dir string) {
	at := lastSeparator(path)
	if at < 0 || at == len(path)-1 {
		return path, ""
	}
	return path[at+1:], path[:at+1]
}

func pathParts(path string) []string {
	var parts []string
	for _, p := range sepRe.Split(path, -1) {
		if p != "" {
			parts = append(parts, p)
		}
	}
	return parts
}

func pathTail(path string, depth int) string {
	parts := pathParts(path)
	if len(parts) == 0 {
		return path
	}
	if depth > len(parts) {
		depth = len(parts)
	}
	return strings.Join(parts[len(parts)-depth:], "/")
}

func repoFolder(repo string) string {
	if tail := pathTail(repo, 1); tail != "" {
		return tail
	}
	return repo
}

func projectLabel(repo string, others []string) string {
	base := repoFolder(repo)
	var same []string
	for _, other := range others {
		if other != repo && repoFolder(other) == base {
			same = append(same, other)
		}
	}
	if len(same) == 0 {
		return base
	}
	deepest := len(pathParts(repo))
	depth := 2
	for depth < deepest {
		tail := pathTail(repo, depth)
		clash := false
		for _, other := range same {
			if pathTail(other, depth) == tail {
				clash = true
				break
			}
		}
		if !clash {
			break
		}
		depth++
	}
	return pathTail(repo, depth)
}

func repoChipLabel(repos, clones, known []string) string {
	if len(repos) > 0 {
		primary := repos[0]
		extra := len(repos) - 1 + len(clones)
		name := projectLabel(primary, append(slices.Clone(known), repos[1:]...))
		if extra > 0 {
			return fmt.Sprintf("%s +%d", name, extra)
		}
		return name
	}
	if len(clones) == 0 {
		return ""
	}
	name := cloneLabel(clones[0])
	if len(clones) > 1 {
		return fmt.Sprintf("%s +%d", name, len(clones)-1)
	}
	return name
}

func cloneLabel(ref string) string {
	ref = strings.TrimSuffix(ref, ".git")
	parts := strings.FieldsFunc(ref, func(r rune) bool { return r == '/' || r == ':' })
	if len(parts) > 2 {
		parts = parts[len(parts)-2:]
	}
	return strings.Join(parts, "/")
}

func isAbsolutePath(path string) bool {
	return strings.HasPrefix(path, "/") || isWindowsPath(path)
}

func isPathInput(value string) bool {
	return strings.HasPrefix(value, "~") || strings.Contains(value, "/") || isWindowsPath(value)
}

func expandTilde(value, home string) string {
	if home == "" {
		return value
	}
	if value == "~" {
		return home
	}
	if strings.HasPrefix(value, "~/") || strings.HasPrefix(value, `~\`) {
		return home + value[1:]
	}
	return value
}

func stripTrailingSlash(path string) string {
	root := 1
	if isWindowsPath(path) && len(path) >= 3 && path[1] == ':' {
		root = 3
	}
	end := len(path)
	for end > root && (path[end-1] == '/' || (isWindowsPath(path) && path[end-1] == '\\')) {
		end--
	}
	return path[:end]
}

func repoMatches(path, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if strings.ContainsAny(q, `/\`) {
		return strings.Contains(strings.ToLower(path), q)
	}
	return strings.Contains(strings.ToLower(repoFolder(path)), q)
}

func repoMatchRank(path, query string) int {
	q := strings.ToLower(strings.TrimSpace(query))
	base := strings.ToLower(repoFolder(path))
	if base == q {
		return 0
	}
	if strings.Contains(base, q) {
		return 1
	}
	return 2
}

var gitURL = regexp.MustCompile(`(?i)^(?:https?|ssh|git)://[A-Za-z0-9\[\]\S*]+$|^[A-Za-z0-9._-]+@[A-Za-z0-9][A-Za-z0-9.-]*:\S+$`)

var githubShorthand = regexp.MustCompile(`(?i)^([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100})$`)

func shorthandName(v string) (string, bool) {
	m := githubShorthand.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return "", false
	}
	repo := m[2]
	trimmed := strings.TrimSuffix(strings.TrimSuffix(repo, ".git"), ".")
	if strings.Trim(trimmed, ".") == "" {
		return "", false
	}
	return m[1] + "/" + strings.TrimSuffix(repo, ".git"), true
}

var githubHost = regexp.MustCompile(`(?i)^(?:https?://(?:www\.)?github\.com/|(?:ssh://)?git@github\.com[:/])`)

func cloneSource(query string) string {
	v := strings.TrimSpace(query)
	if gitURL.MatchString(v) || func() bool { _, ok := shorthandName(v); return ok }() {
		return v
	}
	return ""
}

func githubRepoName(query string) string {
	v := strings.TrimSpace(query)
	stripped := githubHost.ReplaceAllString(v, "")
	if stripped == v {
		if name, ok := shorthandName(v); ok {
			return strings.ToLower(name)
		}
		return ""
	}
	cleaned := strings.FieldsFunc(stripped, func(r rune) bool { return r == '/' || r == '?' || r == '#' })
	if len(cleaned) < 2 {
		return ""
	}
	return strings.ToLower(cleaned[0] + "/" + strings.TrimSuffix(cleaned[1], ".git"))
}

func githubRepoHeld(held []string, nameWithOwner string) bool {
	name := strings.ToLower(nameWithOwner)
	base := name
	if i := strings.LastIndex(name, "/"); i >= 0 {
		base = name[i+1:]
	}
	for _, path := range held {
		if strings.ToLower(repoFolder(path)) == base || strings.ToLower(path) == "github.com/"+name || strings.ToLower(path) == name {
			return true
		}
	}
	return false
}

func matchBranch(name, query string) string {
	q := strings.ToLower(strings.TrimSpace(query))
	lower := strings.ToLower(name)
	if strings.Contains(lower, q) {
		return "substring"
	}
	if !strings.Contains(q, "/") {
		return ""
	}
	parts := strings.Split(q, "/")
	next := 0
	for _, segment := range strings.Split(lower, "/") {
		if next < len(parts) && strings.HasPrefix(segment, parts[next]) {
			next++
		}
	}
	if next == len(parts) {
		return "segments"
	}
	return ""
}

func filterBranches(all []string, query string) []string {
	if strings.TrimSpace(query) == "" {
		return all
	}
	var substring, segments []string
	for _, name := range all {
		switch matchBranch(name, query) {
		case "substring":
			substring = append(substring, name)
		case "segments":
			segments = append(segments, name)
		}
	}
	return append(substring, segments...)
}
