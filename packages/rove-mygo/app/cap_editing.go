package main

import (
	"encoding/json"
	"log"
	"time"
	"unsafe"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"
)

const (
	caretBlink    = 530 * time.Millisecond
	caretBlinkFor = 30 * time.Second
	caretWidth    = 1.5
)

type textMark struct {
	from, to  int
	underline bool
}

type caretMark struct {
	node, at         int
	left, top, right float32
	height           float32
}

type editor struct {
	host    *node
	caret   caretMark
	marks   map[int][]textMark
	ink     style.Color
	wash    style.Color
	focused bool
	shown   bool
	moved   time.Time
	blink   func()
}

var (
	editors = map[int]*editor{}
	inkedBy = map[int]*editor{}
)

var editing = capability{
	name: "editing",
	host: map[string]func(string){"edit-clip": writeEdited},
	ops: map[string]func(*node, []any){
		"edit":       func(n *node, _ []any) { later = append(later, func() { n.editable() }) },
		"edit-focus": func(n *node, _ []any) { later = append(later, func() { n.editFocus() }) },
		"edit-marks": func(n *node, o []any) { later = append(later, func() { n.editMarks(o) }) },
	},
	drop: func(id int) {
		delete(inkedBy, id)
		if e := editors[id]; e != nil {
			e.rest()
			delete(editors, id)
		}
	},
}

func (n *node) editable() {
	if !n.on || editors[n.id] != nil {
		return
	}
	e := &editor{host: n, marks: map[int][]textMark{}}
	editors[n.id] = e
	n.el.TextClient(e).OnKey(typesNothing).OnFocus(e.focus)
}

func typesNothing(k ui.KeyEvent) bool {
	return k.Mods&ui.Super == 0 && (k.Key == ui.KeyTab || len(domKeys[k.Key][0]) > 1)
}

func (n *node) editFocus() {
	if editors[n.id] != nil && n.on {
		n.el.Focus()
	}
}

func (n *node) editMarks(o []any) {
	e := editors[n.id]
	if e == nil {
		return
	}
	was := e.touched()
	e.ink, e.wash = hex(o[3]), hex(o[4])
	e.caret, e.marks = caretMark{}, map[int][]textMark{}
	if c, ok := o[2].([]any); ok {
		e.caret = caretMark{num(c[0]), num(c[1]), f(c[2]), f(c[3]), f(c[4]), f(c[5])}
	}
	for _, x := range o[5].([]any) {
		m := x.([]any)
		id := num(m[0])
		e.marks[id] = append(e.marks[id], textMark{num(m[1]), num(m[2]), num(m[3]) != 0})
	}
	for id := range e.touched() {
		was[id] = true
	}
	for id := range was {
		e.repaint(id)
	}
	e.wake()
}

func (e *editor) touched() map[int]bool {
	ids := map[int]bool{}
	for id := range e.marks {
		ids[id] = true
	}
	if e.caret.node != 0 {
		ids[e.caret.node] = true
	}
	return ids
}

func (e *editor) repaint(id int) {
	n := nodes[id]
	if n == nil || !n.on || !n.el.Valid() {
		return
	}
	if inkedBy[id] == nil {
		n.el.Draw(func(p *ui.Painter, _ ui.Rect) { paintMarks(p, n) }).
			DrawOver(func(p *ui.Painter, r ui.Rect) { paintCaret(p, n, r) })
	}
	inkedBy[id] = e
	n.el.Repaint()
}

func paintMarks(p *ui.Painter, n *node) {
	e := inkedBy[n.id]
	if e == nil || n.runs == nil {
		return
	}
	t := n.plain()
	for _, m := range e.marks[n.id] {
		for _, r := range n.el.TextRects(runes(t, m.from), runes(t, m.to)) {
			if m.underline {
				p.Fill(ui.Rect{X: r.X, Y: r.Y + r.H - 2, W: r.W, H: 1}, e.ink, 0)
			} else {
				p.Fill(r, e.wash, 0)
			}
		}
	}
}

func paintCaret(p *ui.Painter, n *node, _ ui.Rect) {
	e := inkedBy[n.id]
	if e == nil || e.caret.node != n.id || !e.shown {
		return
	}
	if r, ok := e.caretRect(); ok {
		p.Fill(r, e.ink, 0)
	}
}

func (e *editor) caretRect() (ui.Rect, bool) {
	c := e.caret
	n := nodes[c.node]
	if n == nil || !n.on || !n.el.Valid() {
		return ui.Rect{}, false
	}
	b := n.el.Bounds()
	if n.runs == nil {
		return ui.Rect{X: b.X + c.left, Y: b.Y + c.top, W: caretWidth, H: c.height}, true
	}
	x, y, h := layoutCaret(engineShape(engine(), nodeID(n.el), max(b.W-c.left-c.right, 0)), runes(n.plain(), c.at))
	return ui.Rect{X: b.X + c.left + x, Y: b.Y + c.top + y, W: caretWidth, H: h}, true
}

//go:linkname engineShape github.com/egoist/mygo/ui.(*engine).shape
func engineShape(e unsafe.Pointer, id uint32, width float32) unsafe.Pointer

//go:linkname layoutCaret github.com/egoist/mygo/internal/text.(*Layout).Caret
func layoutCaret(l unsafe.Pointer, index int) (x, y, h float32)

func (e *editor) focus(on bool) {
	e.focused = on
	e.wake()
	e.repaint(e.caret.node)
	if !on {
		send(map[string]any{"t": "edit-blur", "i": e.host.id})
	}
}

func (e *editor) rest() {
	if e.blink != nil {
		e.blink()
		e.blink = nil
	}
	e.shown = false
}

func (e *editor) wake() {
	e.rest()
	if !e.focused || e.caret.node == 0 {
		return
	}
	e.shown, e.moved = true, time.Now()
	e.blink = ctx.After(caretBlink, e.turn)
}

func (e *editor) turn() {
	e.blink = nil
	if editors[e.host.id] != e || !e.focused {
		return
	}
	if e.shown && time.Since(e.moved) > caretBlinkFor {
		return
	}
	e.shown = !e.shown
	e.repaint(e.caret.node)
	e.blink = ctx.After(caretBlink, e.turn)
}

func (e *editor) tell(kind, text string, more map[string]any) {
	latSince("input", upMS(), "text")
	m := map[string]any{"t": kind, "i": e.host.id, "v": text}
	for k, v := range more {
		m[k] = v
	}
	sendWait(m)
}

func (e *editor) replaced(replace bool, from, to int) map[string]any {
	n := nodes[e.caret.node]
	if !replace || n == nil || n.runs == nil {
		return nil
	}
	t := n.plain()
	return map[string]any{"b": n.id, "from": units(t, from), "to": units(t, to)}
}

func (e *editor) InsertText(s string, replace bool, from, to int) {
	e.tell("edit-text", s, e.replaced(replace, from, to))
}

func (e *editor) Compose(s string, caret int, replace bool, from, to int) {
	more := e.replaced(replace, from, to)
	if more == nil {
		more = map[string]any{}
	}
	more["at"] = units(s, caret)
	e.tell("edit-compose", s, more)
}

func (e *editor) EndComposition() { e.tell("edit-compose-end", "", nil) }

func (e *editor) TextInputState() ui.TextInputState {
	st := ui.TextInputState{Multiline: true}
	st.Caret, _ = e.caretRect()
	if n := nodes[e.caret.node]; n != nil && n.runs != nil {
		st.Text = n.plain()
		st.Start = runes(st.Text, e.caret.at)
		st.End = st.Start
	}
	return st
}

func (e *editor) Command(name string, run bool) bool {
	switch name {
	case "copy", "cut":
		if run {
			e.tell("edit-"+name, "", nil)
		}
	case "paste":
		if run {
			e.paste()
		}
	default:
		return false
	}
	return true
}

func (e *editor) paste() {
	if pasteFiles(e.host.id) {
		return
	}
	html, _ := mygo.Clipboard.ReadFormat(transfer.HTML)
	e.tell("edit-paste", mygo.Clipboard.ReadText(), map[string]any{"html": string(html)})
}

func writeEdited(arg string) {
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
