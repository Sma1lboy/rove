package main

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
)

func mods(m ui.Modifiers) int {
	n := 0
	for i, x := range []ui.Modifiers{ui.Shift, ui.Ctrl, ui.Alt, ui.Super} {
		if m&x != 0 {
			n |= 1 << i
		}
	}
	return n
}

var pointerInput = capability{name: "pointer"}

var pressed, downAt int

func zOf(id int) float32 {
	if n := nodes[id]; n != nil {
		return n.layer.z
	}
	return 0
}

func hit(id int, x, y float32) int {
	n := nodes[id]
	if n == nil || !n.on || !n.el.Valid() {
		return 0
	}
	r := n.el.Bounds()
	in := x >= r.X && y >= r.Y && x < r.X+r.W && y < r.Y+r.H
	if n.kids != nil && (in || !strings.Contains(n.kind, "s")) {
		k := slices.Clone(n.kids.Peek())
		slices.Reverse(k)
		slices.SortStableFunc(k, func(a, b int) int { return cmp.Compare(zOf(b), zOf(a)) })
		for _, c := range k {
			if h := hit(c, x, y); h != 0 {
				return h
			}
		}
	}
	if n.runs != nil && in {
		for _, r := range n.runs.Peek() {
			if r.node != 0 {
				if h := hit(r.node, x, y); h != 0 {
					return h
				}
			}
		}
	}
	if _, fl, _ := strings.Cut(n.kind, ":"); in && !n.layer.inv && !strings.Contains(fl, "t") {
		return id
	}
	return 0
}

func pointerMoved(ev ui.InputEvent) {
	at := hit(root.Peek(), ev.X, ev.Y)
	now := time.Now()
	if at == overAt && !held && now.Sub(movedAt) < 50*time.Millisecond {
		return
	}
	overAt, movedAt = at, now
	send(map[string]any{"t": "move", "i": at, "x": ev.X, "y": ev.Y, "m": mods(ev.Mods), "held": held})
}

var overAt int

var movedAt time.Time

var held bool

func onInput(ev ui.InputEvent) {
	if ev.Kind == ui.InputKeyDown {
		observedKey(ev)
		return
	}
	if ev.Kind == ui.InputPointerMove {
		pointerMoved(ev)
		return
	}
	if ev.Kind != ui.InputPointerDown && ev.Kind != ui.InputPointerUp {
		return
	}
	held = ev.Kind == ui.InputPointerDown
	latSince("input", upMS(), "pointer")
	at := hit(root.Peek(), ev.X, ev.Y)
	if dragsWindow(ev, at) {
		held = false
		return
	}
	m := map[string]any{"i": at, "x": ev.X, "y": ev.Y, "b": []int{0, 2, 1, 3, 4}[min(ev.Button, 4)], "n": ev.Clicks, "m": mods(ev.Mods)}
	if ev.Kind == ui.InputPointerDown {
		m["t"], downAt, pressed = "down", at, 0
		send(m)
		return
	}
	m["t"] = "up"
	sendWait(m)
	if ev.Button == 0 && at == downAt && !ev.Canceled {
		ctx.Post(func() {
			m["t"] = "click"
			if pressed != 0 {
				m["nid"] = pressed
			}
			sendWait(m)
		})
	}
}
