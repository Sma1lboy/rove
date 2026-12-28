package main

import "github.com/egoist/mygo/ui"

var baseTakes bool

var pasteHooked ui.Element

func attachFrame() {
	if !baseTakes {
		baseTakes = true
		takeDrops(base)
	}
	hookPaste()
}

func hookPaste() {
	n := nodes[typing]
	if n == nil || n.area == nil || n.el == pasteHooked {
		return
	}
	pasteHooked = n.el
	id := n.id
	take := func(string) bool { return pasteFiles(id) }
	switch f := n.area.(type) {
	case areaField:
		f.OnPaste(take)
	case inputField:
		f.OnPaste(take)
	}
}
