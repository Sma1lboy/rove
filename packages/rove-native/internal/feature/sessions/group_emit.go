package sessions

func emit(n *node, level int, group string, collapsed map[string]bool, out *[]Item) {
	count := descendants(n)
	folded := count > 0 && collapsed[FoldKey(n.task.ID)]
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
		emit(kid, level+1, group, collapsed, out)
	}
}

func emitPeek(n *node, level int, group string, collapsed map[string]bool, out *[]Item, keep func(*node) bool) {
	if !keep(n) {
		return
	}
	count := descendants(n)
	folded := count > 0 && collapsed[FoldKey(n.task.ID)]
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
		emitPeek(kid, level+1, group, collapsed, out, keep)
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
