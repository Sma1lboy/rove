package sessions

import (
	"sort"
	"strings"

	"rove-native/internal/bridge"
)

func sortRoots(roots []*node, mode SortMode) {
	sort.SliceStable(roots, func(i, j int) bool {
		a, b := roots[i], roots[j]
		ta, tb := tier(a.task), tier(b.task)
		if ta != tb {
			return ta < tb
		}
		if a.task.Pinned {
			if c := compareOrder(a.task, b.task); c != 0 {
				return c < 0
			}
			return a.task.ID < b.task.ID
		}
		if c := compareFor(mode, a, b); c != 0 {
			return c < 0
		}
		if c := compareOrder(a.task, b.task); c != 0 {
			return c < 0
		}
		return a.task.ID < b.task.ID
	})
}

func tier(t bridge.TaskRow) int {
	if t.Pinned {
		return 0
	}
	return 1
}

func orderOf(t bridge.TaskRow) float64 {
	if t.Order != nil {
		return *t.Order
	}
	return t.Rank
}

func compareOrder(a, b bridge.TaskRow) int {
	switch ao, bo := orderOf(a), orderOf(b); {
	case ao < bo:
		return -1
	case ao > bo:
		return 1
	default:
		return 0
	}
}

func compareFor(mode SortMode, a, b *node) int {
	switch mode {
	case SortActivity:
		at, bt := activityStamp(a), activityStamp(b)
		if at != bt {
			if at > bt {
				return -1
			}
			return 1
		}
		return strings.Compare(b.task.ID, a.task.ID)
	case SortAttention:
		if c := compareFloat(a.task.Rank, b.task.Rank); c != 0 {
			return c
		}
		return compareRecent(a.task, b.task)
	case SortName:
		al, bl := strings.ToLower(strings.TrimSpace(a.task.Name())), strings.ToLower(strings.TrimSpace(b.task.Name()))
		if c := strings.Compare(al, bl); c != 0 {
			return c
		}
		return strings.Compare(a.task.ID, b.task.ID)
	case SortDefault:
		return 0
	default:
		return compareRecent(a.task, b.task)
	}
}

func compareFloat(a, b float64) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	default:
		return 0
	}
}

func compareRecent(a, b bridge.TaskRow) int {
	at, bt := updatedStamp(a), updatedStamp(b)
	if at != bt {
		if at > bt {
			return -1
		}
		return 1
	}
	return strings.Compare(b.ID, a.ID)
}

func activityStamp(n *node) int64 {
	if n.meta.ActivitySince > 0 {
		return n.meta.ActivitySince
	}
	return updatedStamp(n.task)
}

func updatedStamp(t bridge.TaskRow) int64 {
	if v := stamp(t.UpdatedAt); v > 0 {
		return v
	}
	return stamp(t.CreatedAt)
}

func sortGroups(groups []*bucket, mode SortMode) {
	rank := func(g *bucket) int {
		if g.bots {
			return 0
		}
		if g.ungrouped {
			return 1
		}
		return 2
	}
	sort.SliceStable(groups, func(i, j int) bool {
		a, b := groups[i], groups[j]
		if ra, rb := rank(a), rank(b); ra != rb {
			return ra < rb
		}
		switch mode {
		case SortName:
			if c := strings.Compare(strings.ToLower(a.label), strings.ToLower(b.label)); c != 0 {
				return c < 0
			}
		case SortRecent:
			aNew, bNew := groupNewest(a), groupNewest(b)
			if aNew != bNew {
				return aNew > bNew
			}
		case SortActivity:
			aNew, bNew := groupActive(a), groupActive(b)
			if aNew != bNew {
				return aNew > bNew
			}
		}
		if a.ungrouped || a.bots {
			return false
		}
		if a.order != b.order {
			return a.order < b.order
		}
		return strings.Compare(a.label, b.label) < 0
	})
}

func groupNewest(b *bucket) int64 {
	var best int64
	for _, n := range b.tasks {
		if v := stamp(n.task.CreatedAt); v > best {
			best = v
		}
	}
	return best
}

func groupActive(b *bucket) int64 {
	var best int64
	for _, n := range b.roots {
		if v := activityStamp(n); v > best {
			best = v
		}
	}
	return best
}
