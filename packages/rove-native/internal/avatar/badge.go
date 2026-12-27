package avatar

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
)

func (a *state) badge(p *ui.Painter, r ui.Rect, sm sample, place func(ui.Rect) ui.Rect) {
	var name string
	var bg, fg s.Color
	switch sm.pose {
	case Waiting:
		name, bg, fg = "question-mark", s.Hex("#f5c400"), s.Hex("#111111")
	case Failed:
		name, bg, fg = "exclamation-mark", s.Hex("#e5484d"), s.Hex("#ffffff")
	default:
		return
	}
	in := 1.0
	if !sm.rest && sm.since < 0.22 {
		in = easeOutQuint(sm.since / 0.22)
		p.AnimationFrame()
	}
	d := float32(float64(r.W) * 0.36 * lerp(0.92, 1, in))
	cx, cy := r.X+r.W*0.86, r.Y+r.H*0.14+float32(10*(1-in))
	ring := a.props.Ring
	if !ring.IsSet() {
		ring = p.Theme().Background
	}
	q := place(ui.Rect{X: cx - d/2, Y: cy - d/2, W: d, H: d})
	p.Fill(ui.Rect{X: q.X - 1.5, Y: q.Y - 1.5, W: q.W + 3, H: q.H + 3}, ring.Alpha(float32(in)), (q.W+3)/2)
	p.Fill(q, bg.Alpha(float32(in)), q.W/2)
	if svg, ok := icons.Lookup(name); ok {
		p.Icon(svg, ui.Rect{X: q.X + q.W*0.12, Y: q.Y + q.H*0.12, W: q.W * 0.76, H: q.H * 0.76}, fg)
	}
}
