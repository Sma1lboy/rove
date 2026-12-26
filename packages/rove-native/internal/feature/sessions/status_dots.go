package sessions

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

func statusDots(app *state.App, ctx *ui.Context, lookPeek func() Look, sincePeek func() float64, size, dot, gap float32) {
	ui.Box().Style(
		s.Width(size), s.Height(size), s.NoShrink(true),
		s.TextColor(func() s.Color { return LookColor(app.Palette.Get(), lookPeek()) }),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		lk := lookPeek()
		color := LookColor(app.Palette.Peek(), lk)
		now := p.Now()
		step := int64(math.Floor(float64(now.UnixMilli()) / 80.0))
		held := math.Inf(1)
		if since := sincePeek(); since > 0 {
			age := float64(now.UnixMilli()) - since
			if age < 0 {
				age = 0
			}
			held = math.Floor(age / 80.0)
		}
		reduced := p.ReduceMotion()
		var levels [9]float32
		moving := false
		if reduced {
			levels = staticDotLevels(lk)
		} else {
			levels, moving = dotLevels(lk, step, held)
		}
		total := dot*3 + gap*2
		ox := r.X + (r.W-total)/2
		oy := r.Y + (r.H-total)/2
		for i, level := range levels {
			if level <= 0 {
				continue
			}
			if lk == LookDone && level < 0.4 {
				level = 0.4
			}
			col, row := float32(i%3), float32(i/3)
			p.Fill(ui.Rect{
				X: ox + col*(dot+gap), Y: oy + row*(dot+gap), W: dot, H: dot,
			}, color.Alpha(level), dot/2)
		}
		hidden := ctx != nil && ctx.WindowHidden().Peek()
		visible := !r.Intersect(p.Visible()).Empty()
		if moving && !reduced && !hidden && visible {
			next := time.UnixMilli((step + 1) * 80)
			d := next.Sub(now)
			if d < time.Millisecond {
				d = time.Millisecond
			}
			p.RepaintAfter(d)
		}
	})
}

func staticDotLevels(look Look) [9]float32 {
	var lv [9]float32
	switch look {
	case LookWorking:
		dist := [9]float64{1.414, 1, 1.414, 1, 0, 1, 1.414, 1, 1.414}
		for i, d := range dist {
			t := -d * 0.3
			lv[i] = float32(0.35 + 0.65*(0.5+0.5*math.Cos(2*math.Pi*t/1.2)))
		}
	case LookWaiting:
		for i := range lv {
			lv[i] = 1
		}
	case LookPaused:
		for _, i := range []int{0, 3, 6, 2, 5, 8} {
			lv[i] = 1
		}
	case LookError:
		for _, i := range []int{0, 4, 8, 2, 6} {
			lv[i] = 1
		}
	case LookDone:
		for _, i := range []int{3, 7, 5, 2} {
			lv[i] = 1
		}
	case LookIdle:
		for _, i := range []int{1, 2, 5, 8, 7, 6, 3, 0} {
			lv[i] = 0.6
		}
	}
	return lv
}

func dotLevels(look Look, step int64, held float64) ([9]float32, bool) {
	var lv [9]float32
	for i := range lv {
		lv[i] = 0.12
	}
	switch look {
	case LookWorking:
		dist := [9]float64{1.414, 1, 1.414, 1, 0, 1, 1.414, 1, 1.414}
		for i, d := range dist {
			t := float64(step)*0.08 - d*0.3
			lv[i] = float32(0.35 + 0.65*(0.5+0.5*math.Cos(2*math.Pi*t/1.2)))
		}
		return lv, true
	case LookWaiting:
		dips := [4]int64{0, 1, 4, 5}
		dip := false
		mod := ((step % 20) + 20) % 20
		for _, d := range dips {
			if d == mod {
				dip = true
			}
		}
		v := float32(1)
		if dip {
			v = 0.25
		}
		for i := range lv {
			lv[i] = v
		}
		return lv, true
	}
	dots := map[Look][]int{
		LookPaused: {0, 3, 6, 2, 5, 8},
		LookError:  {0, 4, 8, 2, 6},
		LookDone:   {3, 7, 5, 2},
		LookIdle:   {1, 2, 5, 8, 7, 6, 3, 0},
	}[look]
	bright := float32(1)
	if look == LookIdle {
		bright = 0.6
	}
	for rank, dot := range dots {
		lit := math.Min(math.Max(held-float64(rank), 0), 2) / 2
		lv[dot] = bright*float32(lit) + 0.12*float32(1-lit)
	}
	moving := held < float64((len(dots)-1)+2)
	return lv, moving
}
