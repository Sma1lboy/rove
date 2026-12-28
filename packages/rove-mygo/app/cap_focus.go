package main

import (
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
	marks := []string{"sf", "sw"}
	if visible {
		marks = append(marks, "sv")
	}
	for ; n != nil; n = nodes[n.up] {
		if n.mark(marks) {
			marked = append(marked, n)
		}
		marks = []string{"sw"}
	}
}

func (n *node) mark(marks []string) bool {
	draws := false
	for _, m := range marks {
		draws = draws || n.raw[m] != nil
	}
	if !draws && n.marks == nil {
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
