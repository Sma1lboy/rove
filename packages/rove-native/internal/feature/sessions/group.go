package sessions

import (
	"sort"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const (
	KindGroup = "group"
	KindTask  = "task"

	UngroupedKey = "~ungrouped"
	BotsKey      = "~bots"
	MaxRowDepth  = 3
)

type Meta struct {
	Parent        string
	Connector     string
	Unread        bool
	ActivitySince int64
}

type SortMode string

const (
	SortRecent    SortMode = "recent"
	SortActivity  SortMode = "activity"
	SortAttention SortMode = "attention"
	SortName      SortMode = "name"
	SortDefault   SortMode = "default"
)

type Item struct {
	Key        string
	Kind       string
	Label      string
	Group      string
	ID         string
	Depth      int
	Level      int
	ChildCount int
	Collapsed  bool
}

func FoldKey(id string) string { return "t:" + id }

func Build(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool) []Item {
	return build(tasks, meta, collapsed, SortRecent)
}

type node struct {
	task bridge.TaskRow
	meta Meta
	kids []*node
}

type bucket struct {
	key       string
	label     string
	repo      string
	repoID    string
	ungrouped bool
	bots      bool
	order     float64
	tasks     []*node
	roots     []*node
}

func build(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool, mode SortMode) []Item {
	kept := make([]bridge.TaskRow, 0, len(tasks))
	for _, t := range tasks {
		if t.Archived || t.Routine {
			continue
		}
		kept = append(kept, t)
	}
	if len(kept) == 0 {
		return nil
	}
	sort.SliceStable(kept, func(i, j int) bool {
		if c := compareOrder(kept[i], kept[j]); c != 0 {
			return c < 0
		}
		return kept[i].ID < kept[j].ID
	})
	nodes := make(map[string]*node, len(kept))
	for _, t := range kept {
		n := &node{task: t}
		if meta != nil {
			n.meta = meta[t.ID]
		}
		nodes[t.ID] = n
	}
	nested := make(map[string]bool)
	for _, n := range nodes {
		parent := nodes[n.meta.Parent]
		if parent == nil || parent == n || createsCycle(n, parent, nodes) {
			continue
		}
		parent.kids = append(parent.kids, n)
		nested[n.task.ID] = true
	}
	for _, n := range nodes {
		sortFixed(n.kids)
	}

	groups := map[string]*bucket{}
	var order []*bucket
	for _, t := range kept {
		key := UngroupedKey
		label := i18n.T("sessions.ungrouped")
		ungrouped, bots := true, false
		repo, repoID := "", ""
		if meta != nil && meta[t.ID].Connector == "bot" {
			key = BotsKey
			label = i18n.T("sessions.bots")
			ungrouped, bots = false, true
		} else if !t.NoProject && t.Repo != "" && t.Repo != "." {
			repo = t.Repo
			repoID = t.RepoID
			key = repo
			if repoID != "" {
				key = repoID
			}
			ungrouped = false
		}
		b := groups[key]
		if b == nil {
			b = &bucket{
				key: key, repo: repo, repoID: repoID, ungrouped: ungrouped, bots: bots,
				label: label, order: orderOf(t),
			}
			groups[key] = b
			order = append(order, b)
		}
		b.tasks = append(b.tasks, nodes[t.ID])
	}
	projectLabels(order)

	live := make([]*bucket, 0, len(order))
	for _, b := range order {
		for _, n := range b.tasks {
			if !nested[n.task.ID] {
				b.roots = append(b.roots, n)
			}
		}
		if len(b.roots) == 0 {
			continue
		}
		sortRoots(b.roots, mode)
		live = append(live, b)
	}
	sortGroups(live, mode)

	var out []Item
	for _, b := range live {
		out = append(out, Item{Key: "g:" + b.key, Kind: KindGroup, Label: b.label, Group: b.key})
		if collapsed[b.key] {
			continue
		}
		for _, n := range b.roots {
			emit(n, 1, b.key, collapsed, &out)
		}
	}
	return out
}

func emit(n *node, level int, group string, collapsed map[string]bool, out *[]Item) {
	count := descendants(n)
	folded := count > 0 && collapsed[FoldKey(n.task.ID)]
	*out = append(*out, Item{
		Key: "t:" + n.task.ID, Kind: KindTask, Group: group, ID: n.task.ID,
		Depth: min(level, MaxRowDepth), Level: level, ChildCount: count, Collapsed: folded,
	})
	if folded {
		return
	}
	for _, kid := range n.kids {
		emit(kid, level+1, group, collapsed, out)
	}
}

func descendants(n *node) int {
	total := 0
	for _, kid := range n.kids {
		total += 1 + descendants(kid)
	}
	return total
}

func createsCycle(child, parent *node, nodes map[string]*node) bool {
	seen := map[string]bool{child.task.ID: true}
	for cur := parent; cur != nil; {
		if seen[cur.task.ID] {
			return true
		}
		seen[cur.task.ID] = true
		cur = nodes[cur.meta.Parent]
	}
	return false
}

func sortFixed(kids []*node) {
	if len(kids) == 0 {
		return
	}
	sort.SliceStable(kids, func(i, j int) bool {
		a, b := kids[i], kids[j]
		if at, bt := stamp(a.task.CreatedAt), stamp(b.task.CreatedAt); at != bt {
			return at < bt
		}
		return a.task.ID < b.task.ID
	})
}

func stamp(iso string) int64 {
	if iso == "" {
		return 0
	}
	t, err := time.Parse(time.RFC3339Nano, iso)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}
