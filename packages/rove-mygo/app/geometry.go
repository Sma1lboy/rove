package main

import (
	"strings"
)

func geometry(id int) []float32 {
	n := nodes[id]
	if n == nil || !n.on || !n.el.Valid() {
		return make([]float32, 10)
	}
	r := n.el.Bounds()
	g := []float32{r.X, r.Y, r.W, r.H, r.W, r.H, r.W, r.H, 0, 0}
	if strings.Contains(n.kind, "s") && n.kids != nil {
		x, y, mx, my, _ := engineScroll(engine(), nodeID(n.el))
		g[6], g[7], g[8], g[9] = r.W+mx, r.H+my, x, y
	} else if n.area != nil {
		_, h := n.el.MeasureWithin(r.W, 1e30)
		g[7] = max(h, r.H)
	}
	return g
}
