package main

import (
	"strings"
	"time"
	"unicode/utf16"
	"unsafe"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type run struct {
	text  string
	style int
	box   uint32
	click int
	node  int
}

type node struct {
	id            int
	kind          string
	style         *ui.Signal[s.Attr]
	op            *ui.Signal[float32]
	kids          *ui.Signal[[]int]
	runs          *ui.Signal[[]run]
	text          *ui.Signal[string]
	svg           *ui.Signal[*ui.SVG]
	img           *ui.Signal[ui.ImageSource]
	ph            *ui.Signal[string]
	dots          []any
	el            ui.Element
	area          textField
	on            bool
	layer         layer
	ras           *raster
	raw           map[string]any
	marks         []string
	up            int
	at            ui.Rect
	fades         int
	faded         time.Time
	held          bool
	pend          float32
	edited        int
	told          string
	toldComposing bool
	obs           bool
	w, h, sx, sy  float32
}

type layer struct {
	z   float32
	inv bool
}

var layers = map[int]layer{}

var raws = map[int]map[string]any{}

var win *mygo.Window

var ctx *ui.Context

var nodes = map[int]*node{}

var styles = map[int]s.Attr{0: s.Of()}

var svgs = map[string]*ui.SVG{}

var root = (*ui.Signal[int])(nil)

var base ui.Element

var typing int

var start = time.Now()

var later []func()

var watched = map[int]*node{}

//go:linkname engineLayout github.com/egoist/mygo/ui.(*engine).layout
func engineLayout(e unsafe.Pointer)

//go:linkname engineScroll github.com/egoist/mygo/ui.(*engine).scrollLimits
func engineScroll(e unsafe.Pointer, id uint32) (x, y, maxX, maxY float32, rtl bool)

func engine() unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(ctx)) }

func nodeID(el ui.Element) uint32 {
	return (*struct {
		c  unsafe.Pointer
		id uint32
	})(unsafe.Pointer(&el)).id
}

func newNode(id int, kind string) *node {
	n := &node{id: id, kind: kind, style: ui.NewSignalFunc(s.Of(), nil), op: ui.NewSignal[float32](-1)}
	base, _, _ := strings.Cut(kind, ":")
	if make := nodeKinds[base].create; make != nil {
		make(n)
	}
	return n
}

func addStyle(id int, m map[string]any) {
	styles[id] = attr(m)
	raws[id] = m
	if z, inv := m["z"], m["inv"] == true; z != nil || inv {
		layers[id] = layer{f(z), inv}
	}
}

func (n *node) dress(id int) {
	n.raw = raws[id]
	n.style.Set(styles[id])
	n.layer = layers[id]
}

func toRuns(v any) []run {
	l := v.([]any)
	rs := make([]run, 0, len(l))
	for _, x := range l {
		r := x.([]any)
		if len(r) == 1 {
			rs = append(rs, run{node: num(r[0])})
		} else {
			rs = append(rs, run{text: r[0].(string), style: num(r[1]), box: uint32(num(r[2])), click: num(r[3])})
		}
	}
	return rs
}

func num(v any) int { return int(v.(float64)) }

func runes(t string, at int) int {
	n := 0
	for _, r := range t {
		if at <= 0 {
			break
		}
		at -= utf16.RuneLen(r)
		n++
	}
	return n
}

func units(t string, at int) int {
	n := 0
	for _, r := range t {
		if at <= 0 {
			break
		}
		at--
		n += utf16.RuneLen(r)
	}
	return n
}
