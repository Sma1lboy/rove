package main

import (
	"encoding/json"
	"log"
	"strconv"
	"strings"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"
)

var selection = capability{
	name: "selection",
	host: map[string]func(string){"select": selectFromPage, "clipdata": writeSelection},
}

type textPlace struct {
	ID int `json:"id"`
	At int `json:"at"`
}

var (
	selectables = map[int]ui.Element{}
	selectedIn  int
)

func (n *node) selectable() {
	id := n.id
	selectables[id] = n.el.Selectable().CopyData(copySelection)
	ui.Effect(func() {
		el := selectables[id]
		a, b, ok := el.SelectionEnds()
		held := el.Selecting()
		if !ok && selectedIn != id {
			return
		}
		m := map[string]any{"t": "selection", "held": held}
		if ok {
			selectedIn = id
			m["a"], m["f"] = placeOf(a), placeOf(b)
		} else {
			selectedIn = 0
		}
		send(m)
	})
	ui.OnCleanup(func() { delete(selectables, id) })
}

// copySelection is what Copy puts on the clipboard at once: the texts alone.
// The page then writes what a browser would, with HTML, which only it knows.
func copySelection(parts []ui.SelectedText) transfer.Data {
	send(map[string]any{"t": "copy"})
	lines := make([]string, len(parts))
	for i, p := range parts {
		lines[i] = string([]rune(p.Text)[p.Start:p.End])
	}
	return transfer.TextData(strings.Join(lines, "\n"))
}

func writeSelection(arg string) {
	var d struct{ Text, HTML string }
	if err := json.Unmarshal([]byte(arg), &d); err != nil {
		log.Print("copy: ", err)
		return
	}
	mygo.RunOnMain(func() {
		reps := []transfer.Representation{transfer.Bytes(transfer.Text, []byte(d.Text))}
		if d.HTML != "" {
			reps = append(reps, transfer.Bytes(transfer.HTML, []byte(d.HTML)))
		}
		if err := mygo.Clipboard.Write(transfer.New(transfer.NewItem(reps...))); err != nil {
			log.Print("copy: ", err)
		}
	})
}

func holdsSelection() bool {
	el, ok := selectables[selectedIn]
	return ok && el.FocusWithin()
}

func placeOf(p ui.TextPoint) *textPlace {
	for id, n := range nodes {
		if n.on && n.runs != nil && n.el == p.Element {
			return &textPlace{id, units(n.plain(), p.At)}
		}
	}
	return nil
}

func (n *node) plain() string {
	var b strings.Builder
	for _, r := range n.runs.Peek() {
		if r.node != 0 {
			b.WriteString("\uFFFC")
		}
		b.WriteString(r.text)
	}
	return b.String()
}

func pointOf(id, at string) ui.TextPoint {
	n := nodes[whole(id)]
	if n == nil || !n.on || n.runs == nil {
		return ui.TextPoint{}
	}
	return ui.TextPoint{Element: n.el, At: runes(n.plain(), whole(at))}
}

func selectFromPage(arg string) {
	p := strings.Split(arg, ",")
	later = append(later, func() {
		if len(p) != 4 {
			if el, ok := selectables[selectedIn]; ok {
				el.SelectTexts(ui.TextPoint{}, ui.TextPoint{})
			}
			selectedIn = 0
			return
		}
		a, b := pointOf(p[0], p[1]), pointOf(p[2], p[3])
		for id := whole(p[0]); id != 0 && nodes[id] != nil; id = nodes[id].up {
			if el, ok := selectables[id]; ok {
				el.SelectTexts(a, b)
				selectedIn = id
				return
			}
		}
	})
}

func textRects(id int, part string) []float32 {
	n := nodes[id]
	from, to, _ := strings.Cut(part, "-")
	if n == nil || !n.on || n.runs == nil {
		return nil
	}
	t := n.plain()
	out := []float32{}
	for _, r := range n.el.TextRects(runes(t, whole(from)), runes(t, whole(to))) {
		out = append(out, r.X, r.Y, r.W, r.H)
	}
	return out
}

func whole(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}
