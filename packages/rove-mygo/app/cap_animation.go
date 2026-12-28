package main

/*
#cgo CFLAGS: -fblocks -fobjc-arc
#cgo LDFLAGS: -lobjc -framework AppKit -framework QuartzCore -framework JavaScriptCore -framework CoreFoundation
#include "layers.h"
*/
import "C"

import (
	"math"
	"os"
	"time"
	"unsafe"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"golang.org/x/text/width"
)

var animation = capability{
	name: "animation",
	ops: map[string]func(*node, []any){
		"o":  func(n *node, o []any) { n.fade(f(o[2])) },
		"lo": func(n *node, o []any) { n.loop(o[2].([]any), o[3].([]any), f(o[4])) },
		"an": func(n *node, o []any) { n.animate(o[2].([]any)) },
	},
	frame: func() { layerFrame(); motionFrame() },
	drop:  dropPlayer,
}

type floating struct {
	l  unsafe.Pointer
	at ui.Rect
	in ui.Rect
	op float32
	g  spot
}

var floats = map[int]*floating{}

var noLayers = os.Getenv("NOLAYERS") != ""

func layerDump(path string) {
	onWindow(func() { C.layDump(unsafe.Pointer(win.NativeHandle()), C.CString(path)) })
}

func layer1(r, in ui.Rect, radius float32, c style.Color, op, blink float32, lp *loop) unsafe.Pointer {
	var vals, at []float32
	var turn, phase float64
	if lp != nil {
		vals, at, turn, phase = lp.vals, lp.at, lp.turn.Seconds(), math.Mod(time.Since(lp.start).Seconds(), lp.turn.Seconds())
	}
	return C.layNew(unsafe.Pointer(win.NativeHandle()), C.double(r.X), C.double(r.Y), C.double(r.W), C.double(r.H), C.double(radius),
		C.double(c.R)/255, C.double(c.G)/255, C.double(c.B)/255, C.double(c.A)/255, C.double(op), C.double(blink),
		C.double(in.X), C.double(in.Y), C.double(in.W), C.double(in.H), C.int(len(vals)), first(vals), first(at), C.double(turn), C.double(phase))
}

func first(l []float32) *C.float {
	if len(l) == 0 {
		return nil
	}
	return (*C.float)(unsafe.Pointer(&l[0]))
}

type loop struct {
	vals, at []float32
	turn     time.Duration
	start    time.Time
	soon     bool
	done     bool
	css      bool
}

var loops = map[int]*loop{}

func (lp *loop) now() float32 {
	k := float32(math.Mod(time.Since(lp.start).Seconds()/lp.turn.Seconds(), 1))
	i := len(lp.at) - 1
	for i > 0 && lp.at[i] > k {
		i--
	}
	return lp.vals[i]
}

func (n *node) loop(vals, at []any, turn float32) {
	lp := &loop{turn: time.Duration(turn) * time.Millisecond, start: time.Now()}
	for i := range vals {
		lp.vals, lp.at = append(lp.vals, f(vals[i])), append(lp.at, f(at[i]))
	}
	n.held = false
	if fl := floats[n.id]; fl != nil {
		C.layFree(fl.l)
		delete(floats, n.id)
	}
	loops[n.id] = lp
	n.play(lp)
}

func (n *node) play(lp *loop) {
	if !n.dot() && !(lp.css && n.bar()) {
		return
	}
	r, in, open := n.still()
	if c := hex(n.raw["bg"]); open && r == n.at && c.A > 0 && !noLayers {
		clip := in
		if in == r {
			clip = ui.Rect{}
		}
		if l := layer1(r, clip, n.corner(r), c, lp.now(), 0, lp); l != nil {
			floats[n.id] = &floating{l, r, in, lp.now(), spots[n.up]}
			lp.done = false
			n.op.Set(0)
			return
		}
	}
	if r != n.at {
		n.at = r
		n.again(lp)
	}
	if !lp.done {
		lp.done = true
		if !lp.css {
			n.op.Set(lp.now())
		}
	}
}

func (n *node) again(lp *loop) {
	if lp.soon {
		return
	}
	lp.soon = true
	time.AfterFunc(250*time.Millisecond, func() {
		onWindow(func() {
			lp.soon = false
			if loops[n.id] == lp && nodes[n.id] == n && floats[n.id] == nil {
				n.play(lp)
			}
		})
	})
}

func (n *node) fade(v float32) {
	if lp := loops[n.id]; lp != nil {
		delete(loops, n.id)
		if lp.css || !n.rest(v) {
			n.land()
		}
	}
	if f := floats[n.id]; f != nil {
		if v >= 0 {
			f.op = v
			C.layOp(f.l, C.double(v))
			return
		}
		n.land()
	}
	now := time.Now()
	if now.Sub(n.faded) > 10*time.Second {
		n.fades = 0
	}
	n.fades, n.faded = n.fades+1, now
	if noLayers || n.fades <= 2 || v < 0 || !n.dot() {
		n.held = false
		n.op.Set(v)
		return
	}
	r, in, open := n.still()
	if r == n.at && open {
		if c := hex(n.raw["bg"]); c.A > 0 {
			clip := in
			if in == r {
				clip = ui.Rect{}
			}
			if l := layer1(r, clip, r.H/2, c, v, 0, nil); l != nil {
				floats[n.id] = &floating{l, r, in, v, spots[n.up]}
				n.held = false
				n.op.Set(0)
				return
			}
		}
	}
	n.at, n.pend = r, v
	if !n.held {
		n.held = true
		n.settle()
	}
}

// rest puts a still layer in place of a looping one, so that a loop that ends
// draws no frame.
func (n *node) rest(v float32) bool {
	f := floats[n.id]
	if f == nil || v < 0 {
		return false
	}
	clip := f.in
	if clip == f.at {
		clip = ui.Rect{}
	}
	l := layer1(f.at, clip, n.corner(f.at), hex(n.raw["bg"]), v, 0, nil)
	if l == nil {
		return false
	}
	C.layFree(f.l)
	f.l, f.op = l, v
	return true
}

func (n *node) dot() bool {
	if !n.on || !n.el.Valid() || n.kids == nil || len(n.kids.Peek()) > 0 || n.raw["r"] == nil {
		return false
	}
	r := n.el.Bounds()
	return r.W > 0 && r.W == r.H && r.W <= 24
}

func (n *node) still() (r, in ui.Rect, open bool) {
	g := look(n.up)
	r = n.el.Bounds()
	in = r
	if g.clipped {
		in = r.Intersect(g.clip)
	}
	return r, in, g.open && in.W > 0 && in.H > 0
}

type spot struct {
	box, clip     ui.Rect
	clipped, open bool
	shape         int
}

var spots = map[int]spot{}

var shape int

func look(up int) spot {
	n := nodes[up]
	if n == nil || !n.on || !n.el.Valid() {
		return spot{}
	}
	g, shown := spot{box: n.el.Bounds(), shape: shape}, true
	for p := n; p != nil; p = nodes[p.up] {
		if p.layer.inv || p.raw["op"] != nil || p.op.Peek() >= 0 {
			shown = false
		}
		if p.raw["ov"] != nil {
			b := p.el.Bounds()
			if g.clipped {
				b = b.Intersect(g.clip)
			}
			g.clip, g.clipped = b, true
		}
	}
	if !shown {
		return g
	}
	if was, ok := spots[up]; ok && was.shape == shape && was.box == g.box && was.clip == g.clip && was.clipped == g.clipped {
		return was
	}
	in := g.box
	if g.clipped {
		in = in.Intersect(g.clip)
	}
	if in.W > 0 && in.H > 0 {
		top := hit(root.Peek(), in.X+in.W/2, in.Y+in.H/2)
		if t := nodes[top]; t != nil && t.up == up {
			top = up
		}
		for p := n; p != nil && !g.open; p = nodes[p.up] {
			g.open = top == p.id
		}
	}
	spots[up] = g
	return g
}

func (n *node) land() {
	if f := floats[n.id]; f != nil {
		C.layFree(f.l)
		delete(floats, n.id)
		n.fades = 0
		if lp := loops[n.id]; lp != nil {
			f.op, lp.done = lp.now(), true
		}
		n.op.Set(f.op)
	}
}

func layerFrame() {
	now := map[int]spot{}
	for id, f := range floats {
		n := nodes[id]
		if n == nil {
			C.layFree(f.l)
			delete(floats, id)
			continue
		}
		g, ok := now[n.up]
		if !ok {
			g = look(n.up)
			now[n.up] = g
		}
		if !n.on || !n.el.Valid() || !g.open || g.box != f.g.box || g.clip != f.g.clip {
			n.land()
		}
	}
	if len(spots) > 64 {
		spots = map[int]spot{}
	}
	for id, lp := range loops {
		if n := nodes[id]; n == nil {
			delete(loops, id)
		} else if floats[id] == nil {
			n.again(lp)
		}
	}
}

type cursorAt struct {
	r    ui.Rect
	c    style.Color
	want bool
}

const cursorBlink = 0.6

func (t *term) cursor(p *ui.Painter, c terminalCursor) {
	if c.Layer == cursorUnder {
		t.cell = cursorAt{c.Rect, t.bg, c.Shown && c.Focused && t.blink && !c.Blinking}
		t.cellAt = [2]int{int((c.Cell.X-c.Grid.X)/c.CellSize.Width + 0.5), int((c.Cell.Y-c.Grid.Y)/c.CellSize.Height + 0.5)}
	} else if c.Shown && !c.Focused {
		p.Border(c.Rect, c.Color, 1, 0)
	} else if c.Shown {
		p.Fill(c.Rect, c.Color, 0)
		if c.Style == cursorBlock {
			c.DrawText(p, c.Rect, c.TextColor)
		}
	}
}

func (t *term) blank() bool {
	col := 0
	for _, r := range t.t.RowText(t.cellAt[1]) {
		if col >= t.cellAt[0] {
			return col == t.cellAt[0] && r == ' '
		}
		if k := width.LookupRune(r).Kind(); k == width.EastAsianWide || k == width.EastAsianFullwidth || r >= 0x1F300 && r < 0x1FB00 {
			col++
		}
		col++
	}
	return true
}

func (t *term) blinkFrame() {
	now := t.cell
	now.want = now.want && !noLayers && !t.vp.Alt && t.node != nil && t.node.on && t.node.el.Valid()
	if now.want {
		h := hit(root.Peek(), now.r.X+now.r.W/2, now.r.Y+now.r.H/2)
		now.want = h == t.node.id
	}
	if now == t.shown {
		return
	}
	t.shown = now
	t.unblink()
	if !now.want {
		return
	}
	t.wait = time.AfterFunc(600*time.Millisecond, func() {
		onWindow(func() {
			if t.shown == now && t.cover == nil && t.blank() {
				t.cover = layer1(now.r, ui.Rect{}, 0, now.c, 0, cursorBlink, nil)
			}
		})
	})
}

func (t *term) unblink() {
	if t.wait != nil {
		t.wait.Stop()
	}
	if t.cover != nil {
		C.layFree(t.cover)
		t.cover = nil
	}
}

func (n *node) settle() {
	time.AfterFunc(time.Second, func() {
		onWindow(func() {
			if !n.held || nodes[n.id] != n {
				return
			}
			if time.Since(n.faded) < 900*time.Millisecond {
				n.settle()
				return
			}
			n.held = false
			n.op.Set(n.pend)
		})
	})
}
