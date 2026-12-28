package main

var focusing = capability{
	name: "focus",
	ops: map[string]func(*node, []any){
		"f": func(n *node, _ []any) {
			later = append(later, func() {
				if n != nil {
					n.el.Focus()
				} else {
					base.Focus()
				}
			})
		},
	},
}

func focusedOn(id int, on bool) {
	if on {
		typing = id
	} else if typing == id {
		typing = 0
	}
	send(map[string]any{"t": "focus", "i": id, "on": on})
}
