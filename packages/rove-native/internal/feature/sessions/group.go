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
	KindPane  = "pane"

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
	Repo       string
	Depth      int
	Level      int
	ChildCount int
	Collapsed  bool
	Guides     string
	Height     int
	Top        int
	Bots       bool
	Ungrouped  bool
	CanAdd     bool
	TaskID     string
	TabID      string
	LeafID     string
	Active     bool
}

func FoldKey(id string) string { return "t:" + id }

func Build(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool) []Item {
	return build(tasks, meta, collapsed, SortRecent, GroupProject)
}

type node struct {
	task bridge.TaskRow
	meta Meta
	kids []*node
}

type bucket struct {
	key          string
	label        string
	repo         string
	repoID       string
	ungrouped    bool
	bots         bool
	hasConnector bool
	order        float64
	tasks        []*node
	roots        []*node
}

var railStates = []string{"needs", "working", "ready", "idle"}

func stateOfTask(t bridge.TaskRow) string {
	if t.RowStatus != nil {
		switch t.RowStatus.Kind {
		case "attention", "needs-input", "unseen":
			return "needs"
		case "busy", "running":
			return "working"
		}
	}
	switch t.Group {
	case "waiting-on-you":
		return "needs"
	case "working":
		return "working"
	case "landing", "ready-for-review":
		return "ready"
	}
	if t.Status == "done" || (t.PR != nil && t.PR.Lifecycle == "open") {
		return "ready"
	}
	return "idle"
}

func stateLabel(state string) string {
	switch state {
	case "needs":
		return i18n.T("sessions.stateNeeds")
	case "working":
		return i18n.T("sessions.stateWorking")
	case "ready":
		return i18n.T("sessions.stateReady")
	default:
		return i18n.T("sessions.stateIdle")
	}
}

func worstState(a, b string) string {
	for _, s := range railStates {
		if s == a || s == b {
			return s
		}
	}
	return "idle"
}

func subtreeState(n *node) string {
	worst := stateOfTask(n.task)
	for _, kid := range n.kids {
		worst = worstState(worst, subtreeState(kid))
	}
	return worst
}

func build(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool, mode SortMode, group GroupMode) []Item {
	return buildFold(tasks, meta, collapsed, mode, group, false, "")
}

func buildFold(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool, mode SortMode, group GroupMode, peekFolded bool, openID string) []Item {
	kept := make([]bridge.TaskRow, 0, len(tasks))
	for _, t := range tasks {
		if t.Archived || t.Routine || t.Deleting {
			continue
		}
		kept = append(kept, t)
	}
	if len(kept) == 0 {
		return nil
	}
	if meta == nil {
		meta = metaFromTasks(kept)
	}
	sort.SliceStable(kept, func(i, j int) bool {
		if c := compareOrder(kept[i], kept[j]); c != 0 {
			return c < 0
		}
		return kept[i].ID < kept[j].ID
	})
	nodes := make(map[string]*node, len(kept))
	for _, t := range kept {
		nodes[t.ID] = &node{task: t, meta: meta[t.ID]}
	}
	nested := make(map[string]bool)
	for _, t := range kept {
		n := nodes[t.ID]
		parent := nodes[n.meta.Parent]
		if parent == nil || parent == n || createsCycle(n, parent, nodes) {
			continue
		}
		parent.kids = append(parent.kids, n)
		nested[n.task.ID] = true
	}
	for _, n := range nodes {
		sortChildren(n.kids, mode)
	}

	var out []Item
	firstGroup := true
	emitGroup := func(key, label, repo string, bots, ungrouped, canAdd bool, buildRows func()) {
		top, height := 8, 32
		if !firstGroup {
			top, height = 16, 40
		}
		firstGroup = false
		out = append(out, Item{
			Key: "g:" + key, Kind: KindGroup, Label: label, Group: key,
			Repo: repo, Bots: bots, Ungrouped: ungrouped, CanAdd: canAdd,
			Top: top, Height: height,
		})
		if collapsed[key] {
			if !peekFolded || group != GroupProject || key == BotsKey {
				return
			}
			buildRows()
			return
		}
		buildRows()
	}

	switch group {
	case GroupState:
		var roots []*node
		for _, n := range nodes {
			if !nested[n.task.ID] {
				roots = append(roots, n)
			}
		}
		sortRoots(roots, mode)
		byState := map[string][]*node{}
		for _, r := range roots {
			byState[subtreeState(r)] = append(byState[subtreeState(r)], r)
		}
		for _, st := range railStates {
			list := byState[st]
			if len(list) == 0 {
				continue
			}
			state := st
			emitGroup("state:"+state, stateLabel(state), "", false, false, false, func() {
				for _, r := range list {
					emit(r, 1, "state:"+state, openID, collapsed, &out)
				}
			})
		}
	case GroupLatest:
		var roots []*node
		for _, n := range nodes {
			if !nested[n.task.ID] {
				roots = append(roots, n)
			}
		}
		latest := map[string]int64{}
		var latestOf func(n *node) int64
		latestOf = func(n *node) int64 {
			if v, ok := latest[n.task.ID]; ok {
				return v
			}
			best := activityStamp(n)
			for _, kid := range n.kids {
				if v := latestOf(kid); v > best {
					best = v
				}
			}
			latest[n.task.ID] = best
			return best
		}
		sort.SliceStable(roots, func(i, j int) bool {
			a, b := roots[i], roots[j]
			if ta, tb := tier(a.task), tier(b.task); ta != tb {
				return ta < tb
			}
			if a.task.Pinned {
				if c := compareOrder(a.task, b.task); c != 0 {
					return c < 0
				}
				return a.task.ID < b.task.ID
			}
			if la, lb := latestOf(a), latestOf(b); la != lb {
				return la > lb
			}
			return a.task.ID < b.task.ID
		})
		for _, r := range roots {
			emit(r, 1, "~latest", openID, collapsed, &out)
		}
	default:
		groups := map[string]*bucket{}
		var order []*bucket
		for _, t := range kept {
			key := UngroupedKey
			label := i18n.T("sessions.ungrouped")
			ungrouped, bots := true, false
			repo, repoID := "", ""
			if meta[t.ID].Connector == "bot" {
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
			if meta[t.ID].Connector != "" || t.Connector != "" {
				b.hasConnector = true
			}
			b.tasks = append(b.tasks, nodes[t.ID])
		}
		projectLabels(order)
		for _, b := range order {
			if b.bots || b.ungrouped {
				continue
			}
			if label := connectorGroupLabel(b); label != "" {
				b.label = label
			}
		}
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
		for _, b := range live {
			bucket := b
			canAdd := !bucket.bots
			pk := bucket
			emitGroup(pk.key, pk.label, pk.repo, pk.bots, pk.ungrouped, canAdd, func() {
				if collapsed[pk.key] {
					var keep func(*node) bool
					keep = func(n *node) bool {
						if n.task.ID == openID {
							return true
						}
						if LookOf(n.task) != LookIdle {
							return true
						}
						for _, kid := range n.kids {
							if keep(kid) {
								return true
							}
						}
						return false
					}
					for _, n := range pk.roots {
						emitPeek(n, 1, pk.key, openID, collapsed, &out, keep)
					}
					return
				}
				for _, n := range pk.roots {
					emit(n, 1, pk.key, openID, collapsed, &out)
				}
			})
		}
	}

	assignGuides(out)
	return out
}

func emit(n *node, level int, group, openID string, collapsed map[string]bool, out *[]Item) {
	count := descendants(n)
	folded := count > 0 && isFolded(n, collapsed, openID)
	height := 32
	if isBotRow(n.task) {
		height = 46
	}
	*out = append(*out, Item{
		Key: "t:" + n.task.ID, Kind: KindTask, Group: group, ID: n.task.ID,
		Depth: min(level, MaxRowDepth), Level: level, ChildCount: count, Collapsed: folded,
		Height: height,
	})
	if folded {
		return
	}
	for _, kid := range n.kids {
		emit(kid, level+1, group, openID, collapsed, out)
	}
}

func emitPeek(n *node, level int, group, openID string, collapsed map[string]bool, out *[]Item, keep func(*node) bool) {
	if !keep(n) {
		return
	}
	count := descendants(n)
	folded := count > 0 && isFolded(n, collapsed, openID)
	height := 32
	if isBotRow(n.task) {
		height = 46
	}
	*out = append(*out, Item{
		Key: "t:" + n.task.ID, Kind: KindTask, Group: group, ID: n.task.ID,
		Depth: min(level, MaxRowDepth), Level: level, ChildCount: count, Collapsed: folded,
		Height: height,
	})
	if folded {
		return
	}
	for _, kid := range n.kids {
		emitPeek(kid, level+1, group, openID, collapsed, out, keep)
	}
}

func assignGuides(items []Item) {
	depthAt := func(i int) int {
		if items[i].Kind == KindGroup {
			return 0
		}
		return items[i].Depth
	}
	for i := range items {
		if (items[i].Kind != KindTask && items[i].Kind != KindPane) || items[i].Depth < 2 {
			continue
		}
		var b []byte
		depth := items[i].Depth
		for d := 2; d <= depth; d++ {
			j := i + 1
			for j < len(items) && depthAt(j) > d {
				j++
			}
			more := j < len(items) && depthAt(j) == d
			if d == depth {
				if more {
					b = append(b, 't')
				} else {
					b = append(b, 'e')
				}
			} else if more {
				b = append(b, 'p')
			} else {
				b = append(b, 'b')
			}
		}
		items[i].Guides = string(b)
	}
}

const autoFoldChildren = 5

func isFolded(n *node, collapsed map[string]bool, openID string) bool {
	if v, set := collapsed[FoldKey(n.task.ID)]; set {
		return v
	}
	kids := 0
	for _, kid := range n.kids {
		if kid.task.Connector != "bot-chat" {
			kids++
		}
	}
	return kids > autoFoldChildren && !holds(n, openID)
}

func holds(n *node, id string) bool {
	for _, kid := range n.kids {
		if kid.task.ID == id || holds(kid, id) {
			return true
		}
	}
	return false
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

func sortChildren(kids []*node, mode SortMode) {
	if len(kids) == 0 {
		return
	}
	sort.SliceStable(kids, func(i, j int) bool {
		a, b := kids[i], kids[j]
		if ta, tb := tier(a.task), tier(b.task); ta != tb {
			return ta < tb
		}
		ac := a.meta.Connector == "bot-chat" || a.task.Connector == "bot-chat"
		bc := b.meta.Connector == "bot-chat" || b.task.Connector == "bot-chat"
		if ac != bc {
			return ac
		}
		if a.task.Pinned {
			return compareOrder(a.task, b.task) < 0
		}
		switch mode {
		case SortDefault:
			return compareOrder(a.task, b.task) < 0
		case SortActivity:
			return compareNewestTask(b.task, a.task) < 0
		case SortAttention, SortName:
			return compareFor(mode, a, b) < 0
		default:
			return compareNewestTask(a.task, b.task) < 0
		}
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
