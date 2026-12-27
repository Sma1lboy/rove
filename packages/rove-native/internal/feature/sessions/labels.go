package sessions

import (
	"path/filepath"
	"slices"
	"strings"

	"rove-native/internal/i18n"
)

func connectorGroupLabel(g *bucket) string {
	id := ""
	for _, n := range g.tasks {
		if n.meta.Connector != "" {
			id = n.meta.Connector
			break
		}
		if n.task.Connector != "" {
			id = n.task.Connector
			break
		}
	}
	switch id {
	case "bot":
		return i18n.T("sessions.bots")
	case "weixin":
		return i18n.T("sessions.connectorWeixin")
	case "lark":
		return i18n.T("sessions.connectorLark")
	case "inbox":
		return i18n.T("sessions.connectorInbox")
	}
	return ""
}

func projectLabels(groups []*bucket) {
	byBase := map[string][]*bucket{}
	for _, g := range groups {
		if g.ungrouped || g.bots {
			continue
		}
		base := repoLabel(g.repo)
		byBase[base] = append(byBase[base], g)
	}
	for base, same := range byBase {
		if !slices.ContainsFunc(same, func(g *bucket) bool { return g.repo != same[0].repo }) {
			for _, g := range same {
				g.label = base
			}
			continue
		}
		for _, g := range same {
			g.label = mergedLabel(g, same)
		}
	}
}

func mergedLabel(g *bucket, same []*bucket) string {
	if g.repoID != "" {
		if name := ownerAndName(g.repoID); name != "" {
			dup := false
			for _, other := range same {
				if other == g {
					continue
				}
				if other.repoID != g.repoID && ownerAndName(other.repoID) == name {
					dup = true
					break
				}
			}
			if dup {
				return g.repoID
			}
			return name
		}
	}
	parts := pathParts(g.repo)
	if len(parts) == 0 {
		return g.repo
	}
	for depth := 2; depth <= len(parts); depth++ {
		tail := strings.Join(parts[len(parts)-depth:], "/")
		dup := false
		for _, other := range same {
			if other == g || other.repo == g.repo {
				continue
			}
			op := pathParts(other.repo)
			if len(op) >= depth && strings.Join(op[len(op)-depth:], "/") == tail {
				dup = true
				break
			}
		}
		if !dup {
			return tail
		}
	}
	return g.repo
}

func ownerAndName(id string) string {
	if id == "" || strings.HasPrefix(id, "root:") {
		return ""
	}
	parts := strings.Split(id, "/")
	if len(parts) < 2 {
		return ""
	}
	return parts[len(parts)-2] + "/" + parts[len(parts)-1]
}

func pathParts(path string) []string {
	path = strings.ReplaceAll(path, "\\", "/")
	parts := strings.Split(path, "/")
	out := parts[:0]
	for _, part := range parts {
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func repoLabel(repo string) string {
	trimmed := strings.TrimRight(repo, "/\\")
	base := filepath.Base(trimmed)
	if base == "." || base == "/" || base == "" {
		return repo
	}
	return base
}
