// Package readplace returns a chat list to where each session was being read.
package readplace

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type Place struct {
	Row, Newest string
	Offset      float32
}

// Keeper is one mounted list's side of the places kept across sessions.
type Keeper struct {
	Places map[string]Place
	// Rows are the elements of the rows the list has made, by row key.
	Rows map[string]ui.Element

	shown   string
	pending *Place
}

type List interface {
	Valid() bool
	Bounds() ui.Rect
	Visible() (first, last int)
	AtEnd() bool
	ScrollTo(i int, align s.Alignment, a ...ui.Animation)
	ScrollBy(dy float32) bool
	ScrollToEnd()
	HoldPlace()
}

// Frame runs after each frame: keys are the rows of the session in view.
// It reports a session newly shown, and whether rows came in since it was left.
func (k *Keeper) Frame(list List, session string, keys []string, stay bool) (switched, unread bool) {
	if !list.Valid() || len(keys) == 0 {
		return false, false
	}
	newest := keys[len(keys)-1]
	if session != k.shown {
		k.shown, k.pending = session, nil
		if stay {
			return true, false
		}
		if p, ok := k.Places[session]; ok {
			for i, key := range keys {
				if key == p.Row {
					k.pending = &p
					list.HoldPlace()
					list.ScrollTo(i, s.Start)
					return true, p.Newest != newest
				}
			}
			delete(k.Places, session)
		}
		list.ScrollToEnd()
		return true, false
	}
	if p := k.pending; p != nil {
		k.pending = nil
		if row, ok := k.Rows[p.Row]; ok && row.Valid() {
			list.ScrollBy(row.Bounds().Y - list.Bounds().Y - p.Offset)
		}
		return false, false
	}
	if list.AtEnd() {
		delete(k.Places, session)
		return false, false
	}
	first, _ := list.Visible()
	if first < 0 || first >= len(keys) {
		return false, false
	}
	if row, ok := k.Rows[keys[first]]; ok && row.Valid() {
		seen := newest
		if p, ok := k.Places[session]; ok && p.Row == keys[first] {
			seen = p.Newest
		}
		k.Places[session] = Place{Row: keys[first], Newest: seen, Offset: row.Bounds().Y - list.Bounds().Y}
	}
	return false, false
}
