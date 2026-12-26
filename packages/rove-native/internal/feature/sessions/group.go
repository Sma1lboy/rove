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
	return buildFold(tasks, meta, collapsed, mode, group, false, "", nil)
}

func buildFold(tasks []bridge.TaskRow, meta map[string]Meta, collapsed map[string]bool, mode SortMode, group GroupMode, peekFolded bool, openID string, find *finder) []Item {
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

	e := &emitter{openID: openID, collapsed: collapsed, find: find}
	firstGroup := true
	emitGroup := func(key, label, repo string, bots, ungrouped, canAdd bool, buildRows func()) {
		top, height := 8, 32
		if !firstGroup {
			top, height = 16, 40
		}
		firstGroup = false
		e.out = append(e.out, Item{
			Key: "g:" + key, Kind: KindGroup, Label: label, Group: key,
			Repo: repo, Bots: bots, Ungrouped: ungrouped, CanAdd: canAdd,
			Top: top, Height: height,
		})
		if collapsed[key] && find == nil {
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
			list := e.matching(byState[st], stateLabel(st))
			if len(list) == 0 {
				continue
			}
			state := st
			hit := e.groupHit
			emitGroup("state:"+state, stateLabel(state), "", false, false, false, func() {
				e.groupHit = hit
				for _, r := range list {
					e.emit(r, 1, "state:"+state, false)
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
		for _, r := range e.matching(roots, "") {
			e.emit(r, 1, "~latest", false)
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
		for _, pk := range live {
			roots := e.matching(pk.roots, pk.label)
			if len(roots) == 0 {
				continue
			}
			hit := e.groupHit
			emitGroup(pk.key, pk.label, pk.repo, pk.bots, pk.ungrouped, !pk.bots, func() {
				e.groupHit, e.keep = hit, nil
				if collapsed[pk.key] && find == nil {
					e.keep = func(n *node) bool { return holdsLive(n, openID) }
				}
				for _, n := range roots {
					e.emit(n, 1, pk.key, false)
				}
			})
		}
	}

	assignGuides(e.out)
	return e.out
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
