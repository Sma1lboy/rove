package main

import "strings"

var focusing = capability{
	name: "focus",
	ops: map[string]func(*node, []any){
		"f": func(n *node, _ []any) {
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

func (n *node) takesKeys() bool { return n.area != nil || strings.HasPrefix(n.kind, "term") }

func focusedOn(id int, on bool) {
	if on {
		typing = id
	} else if typing == id {
		typing = 0
	}
	send(map[string]any{"t": "focus", "i": id, "on": on})
}
