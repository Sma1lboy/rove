package main

import (
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"
)

var focusing = capability{
	name: "focus",
	ops: map[string]func(*node, []any){
		"f": func(n *node, o []any) {
			markFocus(n, len(o) > 2 && num(o[2]) == 1)
			later = append(later, func() {
				if n != nil && n.takesKeys() {
					n.el.Focus()
				} else if !holdsSelection() {
					base.Focus()
				}
			})
		},
	},
}

var marked []*node

func markFocus(n *node, visible bool) {
	for _, m := range marked {
		m.mark(nil)
	}
	marked = nil
	if n == nil || n.takesKeys() {
		return
	}
	marks := map[*node][]string{}
	self := []string{"sf", "sw"}
	if visible {
		self = append(self, "sv")
	}
	for at := n; at != nil; at = nodes[at.up] {
		marks[at] = append(marks[at], self...)
		self = []string{"sw"}
		if !at.isGroup() {
			continue
		}
		group := []string{"gf"}
		if at == n {
			group = append(group, "gs")
			if visible {
				group = append(group, "gv")
			}
		}
		at.within(func(c *node) {
			if c.draws(group) {
				marks[c] = append(marks[c], group...)
			}
		})
	}
	for n, m := range marks {
		if n.mark(m) {
			marked = append(marked, n)
		}
	}
}

func (n *node) draws(marks []string) bool {
	return slices.ContainsFunc(marks, func(m string) bool { return n.raw[m] != nil })
}

func (n *node) isGroup() bool {
	_, flags, _ := strings.Cut(n.kind, ":")
	return strings.Contains(flags, "g")
}

func (n *node) within(do func(*node)) {
	var ids []int
	if n.kids != nil {
		ids = n.kids.Peek()
	}
	if n.runs != nil {
		for _, r := range n.runs.Peek() {
			if r.node != 0 {
				ids = append(slices.Clip(ids), r.node)
			}
		}
	}
	for _, id := range ids {
		if c := nodes[id]; c != nil {
			do(c)
			c.within(do)
		}
	}
}

func (n *node) mark(marks []string) bool {
	if !n.draws(marks) && n.marks == nil {
		return false
	}
	n.marks = marks
	n.style.Set(n.style.Peek())
	return true
}

func pageMovesFocus(k ui.KeyEvent) bool { return k.Key == ui.KeyTab && k.Mods&^ui.Shift == 0 }

func (n *node) takesKeys() bool { return n.area != nil || strings.HasPrefix(n.kind, "term") }

func focusedOn(id int, on bool) {
	if on {
		typing = id
	} else if typing == id {
		typing = 0
	}
	send(map[string]any{"t": "focus", "i": id, "on": on})
}
