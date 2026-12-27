package workspace

import (
	"strconv"
	"strings"

	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/i18n"
)

func tabLabel(t Tab) string {
	if t.Title != "" {
		return t.Title
	}
	if t.EngineName != "" {
		return t.EngineName
	}
	if t.Kind == "engine" {
		return i18n.T("workspace.tabEngine")
	}
	return i18n.T("workspace.tabShell")
}

func tabLabelPeek(t Tab) string {
	if t.Title != "" {
		return t.Title
	}
	if t.EngineName != "" {
		return t.EngineName
	}
	if t.Kind == "engine" {
		return i18n.Peek("workspace.tabEngine")
	}
	return i18n.Peek("workspace.tabShell")
}

func leafNames(tab Tab) map[string]string {
	seen := map[string]int{}
	out := map[string]string{}
	for _, leaf := range tab.Leaves() {
		if leaf.Title != "" {
			out[leaf.ID] = leaf.Title
			continue
		}
		base := leaf.EngineName
		if leaf.Own {
			base = tabLabelPeek(tab)
		}
		if base == "" {
			base = i18n.Peek("workspace.tabShell")
		}
		seen[base]++
		if seen[base] == 1 {
			out[leaf.ID] = base
		} else {
			out[leaf.ID] = base + " " + strconv.Itoa(seen[base])
		}
	}
	return out
}

func leafSignature(split *SplitView) string {
	if split == nil {
		return ""
	}
	leaves := tabdata.LeavesOf(split.Root)
	ids := make([]string, len(leaves))
	for i, l := range leaves {
		ids[i] = l.ID
	}
	return strings.Join(ids, ",")
}

func splitKey(split *SplitView) string {
	if split == nil {
		return ""
	}
	var b strings.Builder
	var walk func(n SplitNode)
	walk = func(n SplitNode) {
		if n.Kind == "leaf" {
			b.WriteString("L:")
			b.WriteString(n.ID)
			if n.Own {
				b.WriteString(":own")
			}
			b.WriteString(";")
			return
		}
		b.WriteString("G:")
		b.WriteString(n.Orientation)
		b.WriteString("[")
		for _, c := range n.Children {
			walk(c)
		}
		b.WriteString("]")
	}
	walk(split.Root)
	return b.String()
}

func splitLeavesOrdered(split *SplitView) []string {
	if split == nil {
		return nil
	}
	leaves := tabdata.LeavesOf(split.Root)
	out := make([]string, len(leaves))
	for i, l := range leaves {
		out[i] = l.ID
	}
	return out
}

func splitActive(s *SplitView) string {
	if s == nil {
		return ""
	}
	return s.ActiveLeafID
}
