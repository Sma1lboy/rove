package workspace

import (
	"strconv"
	"strings"

	"rove-native/internal/i18n"
)

type TabExit struct {
	Code   *int   `json:"code"`
	Signal string `json:"signal"`
}

type TabStatus struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	State       string  `json:"state"`
	Since       float64 `json:"since"`
	Alive       bool    `json:"alive"`
	Restored    bool    `json:"restored"`
	Tracked     bool    `json:"tracked"`
	Engine      string  `json:"engine"`
	Queue       string  `json:"queue"`
	Pane        string  `json:"pane"`
	AutoResumes bool    `json:"autoResumes"`
}

type SplitNode struct {
	Kind        string      `json:"kind"`
	ID          string      `json:"id"`
	Title       string      `json:"title"`
	Own         bool        `json:"own"`
	EngineName  string      `json:"engineName"`
	Orientation string      `json:"orientation"`
	Children    []SplitNode `json:"children"`
}

type SplitView struct {
	Root         SplitNode `json:"root"`
	ActiveLeafID string    `json:"activeLeafId"`
}

type Tab struct {
	Index          int
	ID             string     `json:"id"`
	Kind           string     `json:"kind"`
	Title          string     `json:"title"`
	EngineName     string     `json:"engineName"`
	EngineProtocol string     `json:"engineProtocol"`
	Alive          *bool      `json:"alive"`
	EngineAlive    *bool      `json:"engineAlive"`
	Split          *SplitView `json:"split"`
	Exit           *TabExit   `json:"exit"`
	Status         *TabStatus `json:"status"`
	ViewOf         string     `json:"viewOf"`
	Conversation   string     `json:"conversation"`
}

type tabsReply struct {
	Tabs []Tab `json:"tabs"`
}

func (t Tab) Leaves() []SplitNode {
	if t.Split == nil {
		return nil
	}
	return leavesOf(t.Split.Root)
}

func (t Tab) IsSplit() bool {
	return t.Split != nil && len(t.Leaves()) > 1
}

func (t Tab) HasLeaf(id string) bool {
	if id == "" || id == "leaf-1" {
		if t.Split == nil {
			return true
		}
		for _, l := range t.Leaves() {
			if l.ID == "leaf-1" {
				return true
			}
		}
		return false
	}
	for _, l := range t.Leaves() {
		if l.ID == id {
			return true
		}
	}
	return false
}

func (t Tab) HasLivePane() bool {
	if t.Alive == nil || *t.Alive {
		return true
	}
	if t.Split == nil {
		return false
	}
	for _, l := range t.Leaves() {
		if !l.Own {
			return true
		}
	}
	return false
}

func leavesOf(root SplitNode) []SplitNode {
	var out []SplitNode
	var walk func(n SplitNode)
	walk = func(n SplitNode) {
		if n.Kind == "leaf" {
			out = append(out, n)
			return
		}
		for _, c := range n.Children {
			walk(c)
		}
	}
	walk(root)
	return out
}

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
	leaves := leavesOf(split.Root)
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
	leaves := leavesOf(split.Root)
	out := make([]string, len(leaves))
	for i, l := range leaves {
		out[i] = l.ID
	}
	return out
}

func sameTab(a, b Tab) bool {
	return a.Index == b.Index && a.ID == b.ID && a.Kind == b.Kind && a.Title == b.Title &&
		a.EngineName == b.EngineName && a.EngineProtocol == b.EngineProtocol &&
		boolEqual(a.Alive, b.Alive) && boolEqual(a.EngineAlive, b.EngineAlive) &&
		a.ViewOf == b.ViewOf && a.Conversation == b.Conversation &&
		sameSplit(a.Split, b.Split) &&
		sameExit(a.Exit, b.Exit) && sameStatus(a.Status, b.Status)
}

func sameSplit(a, b *SplitView) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.ActiveLeafID == b.ActiveLeafID && sameSplitNode(a.Root, b.Root)
}

func sameSplitNode(a, b SplitNode) bool {
	if a.Kind != b.Kind || a.ID != b.ID || a.Title != b.Title || a.Own != b.Own ||
		a.EngineName != b.EngineName || a.Orientation != b.Orientation || len(a.Children) != len(b.Children) {
		return false
	}
	for i := range a.Children {
		if !sameSplitNode(a.Children[i], b.Children[i]) {
			return false
		}
	}
	return true
}

func splitActive(s *SplitView) string {
	if s == nil {
		return ""
	}
	return s.ActiveLeafID
}

func sameExit(a, b *TabExit) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Signal == b.Signal && intEqual(a.Code, b.Code)
}

func sameStatus(a, b *TabStatus) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func boolEqual(a, b *bool) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func intEqual(a, b *int) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func tabsEqual(a, b []Tab) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if !sameTab(a[i], b[i]) {
			return false
		}
	}
	return true
}
