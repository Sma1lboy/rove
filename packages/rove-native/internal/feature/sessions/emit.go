package sessions

// emitter walks a session tree into rows. keep hides rows of a folded project; find hides what a search misses.
type emitter struct {
	out       []Item
	openID    string
	collapsed map[string]bool
	keep      func(*node) bool
	find      *finder
	groupHit  bool
}

func (e *emitter) selfHit(n *node) bool { return e.groupHit || e.find.task(n.task) }

func (e *emitter) hasHit(n *node) bool {
	if e.selfHit(n) {
		return true
	}
	for _, kid := range n.kids {
		if e.hasHit(kid) {
			return true
		}
	}
	return false
}

// matching drops the roots a search hides, so an emptied group gets no header.
func (e *emitter) matching(roots []*node, label string) []*node {
	if e.find == nil {
		return roots
	}
	e.groupHit = label != "" && e.find.query != "" && e.find.label(label)
	var out []*node
	for _, n := range roots {
		if e.hasHit(n) {
			out = append(out, n)
		}
	}
	return out
}

// emit writes n and its visible descendants; open means an ancestor matched the search.
func (e *emitter) emit(n *node, level int, group string, open bool) {
	if e.keep != nil && !e.keep(n) {
		return
	}
	count, folded := descendants(n), false
	if e.find != nil {
		if level > 1 && !open && !e.hasHit(n) {
			return
		}
		open = open || e.selfHit(n)
		count = 0
	} else {
		folded = count > 0 && isFolded(n, e.collapsed, e.openID)
	}
	height := 32
	if isBotRow(n.task) {
		height = 46
	}
	e.out = append(e.out, Item{
		Key: "t:" + n.task.ID, Kind: KindTask, Group: group, ID: n.task.ID,
		Depth: min(level, MaxRowDepth), Level: level, ChildCount: count, Collapsed: folded,
		Height: height,
	})
	if folded {
		return
	}
	for _, kid := range n.kids {
		e.emit(kid, level+1, group, open)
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

// holdsLive reports whether n or anything under it is open or doing something, so a folded project still shows it.
func holdsLive(n *node, openID string) bool {
	if n.task.ID == openID || LookOf(n.task) != LookIdle {
		return true
	}
	for _, kid := range n.kids {
		if holdsLive(kid, openID) {
			return true
		}
	}
	return false
}
