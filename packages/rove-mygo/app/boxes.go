package main

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

var boxes = capability{
	name: "boxes",
	ops: map[string]func(*node, []any){
		"s": func(n *node, o []any) {
			n.land()
			n.dress(num(o[2]))
		},
		"k": func(n *node, o []any) {
			var kids []int
			for _, x := range o[2].([]any) {
				kids = append(kids, num(x))
				if c := nodes[num(x)]; c != nil {
					c.up = n.id
				}
			}
			n.kids.Set(kids)
		},
		"t": func(n *node, o []any) { n.runs.Set(toRuns(o[2])) },
		"c": func(n *node, o []any) {
			n.dots = o[2].([]any)
			if n.on {
				n.el.Repaint()
			}
		},
		"sc": func(n *node, o []any) {
			x, y := f(o[2]), f(o[3])
			later = append(later, func() { n.el.ScrollTo(x, y) })
		},
		"ob": func(n *node, _ []any) {
			n.obs = true
			watched[n.id] = n
		},
	},
	kinds: map[string]kind{
		"box":    {func(n *node) { n.kids = ui.NewSignalFunc([]int(nil), nil) }, mountBox},
		"text":   {func(n *node) { n.runs = ui.NewSignalFunc([]run(nil), nil) }, mountText},
		"rich":   {func(n *node) { n.runs = ui.NewSignalFunc([]run(nil), nil) }, mountRich},
		"canvas": {nil, mountCanvas},
	},
}

func mount(id int) {
	n := nodes[id]
	if n == nil {
		return
	}
	style := s.Dynamic(func() s.Attr {
		st := n.style.Get()
		if v := n.op.Get(); v >= 0 {
			st = s.Of(st, s.Opacity(v))
		}
		for _, mark := range n.marks {
			if v, ok := n.raw[mark].(map[string]any); ok {
				st = s.Of(st, attr(v))
			}
		}
		return st
	})
	base, flags, _ := strings.Cut(n.kind, ":")
	nodeKinds[base].mount(n, flags, style)
	if base != "term" && strings.Contains(flags, "t") {
		n.el.PassThrough(true)
	}
	n.on = true
}

func mountBox(n *node, flags string, style s.Attr) {
	n.el = ui.Box().Style(style)
	if strings.HasPrefix(flags, "b") {
		if y, err := strconv.ParseFloat(strings.TrimRight(flags[1:], "tgsun"), 32); err == nil {
			n.el.Baseline(float32(y))
		}
	}
	if strings.Contains(flags, "g") {
		n.el.Group()
	}
	if strings.Contains(flags, "u") {
		n.selectable()
	}
	if strings.Contains(flags, "n") {
		n.el.Unselectable()
	}
	if strings.Contains(flags, "s") {
		watched[n.id] = n
		n.el.OnScroll(func(e ui.ScrollEvent) bool {
			if dx, dy := e.Distance(); dy != 0 || dx != 0 {
				send(map[string]any{"t": "wheel", "i": n.id, "dx": dx, "dy": dy})
			}
			return false
		})
	}
	n.el.Children(func() { ui.For(n.kids, func(k int) int { return k }, mount) })
}

func mountText(n *node, _ string, style s.Attr) {
	n.el = ui.Spans(func() []ui.Span {
		runs := n.runs.Get()
		out := make([]ui.Span, len(runs))
		for i, r := range runs {
			out[i] = ui.Span{Text: r.text, Style: styles[r.style], Box: r.box}
		}
		return out
	}).Style(style)
}

type inlineItem struct {
	i int
	r run
}

func mountRich(n *node, _ string, style s.Attr) {
	items := func() []inlineItem {
		var out []inlineItem
		for i, r := range n.runs.Get() {
			out = append(out, inlineItem{i, r})
		}
		return out
	}
	key := func(x inlineItem) int {
		if x.r.node != 0 {
			return -x.r.node
		}
		return x.i
	}
	n.el = ui.RichText(func() {
		ui.For(items, key, func(x inlineItem) {
			if x.r.node != 0 {
				mount(x.r.node)
				return
			}
			e := ui.Text(x.r.text).Style(styles[x.r.style])
			if x.r.click != 0 {
				e.OnClick(func() { pressed = x.r.click })
			}
		})
	}).Style(style)
}

func mountCanvas(n *node, _ string, style s.Attr) {
	n.el = ui.Box().Style(style).Draw(func(p *ui.Painter, r ui.Rect) {
		if n.dots == nil {
			return
		}
		kx, ky := r.W/f(n.dots[0]), r.H/f(n.dots[1])
		for _, g := range n.dots[2].([]any) {
			g := g.([]any)
			c, l := hex(g[0]).Alpha(f(g[1])), g[2].([]any)
			for i := 0; i+3 < len(l); i += 4 {
				p.Fill(ui.Rect{X: r.X + f(l[i])*kx, Y: r.Y + f(l[i+1])*ky, W: f(l[i+2]) * kx, H: f(l[i+3]) * ky}, c, 0)
			}
		}
	})
}
