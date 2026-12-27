package statusdots

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Look string

const (
	Working Look = "working"
	Waiting Look = "waiting"
	Paused  Look = "paused"
	Error   Look = "error"
	Done    Look = "done"
	Idle    Look = "idle"
)

const (
	stepMs     = 80
	rippleS    = 1.2
	lag        = 0.3
	dim        = 0.35
	dip        = 0.25
	faint      = 0.12
	fade       = 2
	blinkSteps = 20
	doneFloor  = 0.4
)

var shapes = map[Look][]int{
	Paused: {0, 3, 6, 2, 5, 8},
	Error:  {0, 4, 8, 2, 6},
	Done:   {3, 7, 5, 2},
	Idle:   {1, 2, 5, 8, 7, 6, 3, 0},
}

func LookOf(kind, reason string, autoResumes bool) Look {
	switch kind {
	case "busy", "running":
		return Working
	case "needs-input":
		return Waiting
	case "attention":
		if reason == "rate_limited" && autoResumes {
			return Paused
		}
		return Error
	case "unseen":
		return Done
	}
	return Idle
}

func Color(p theme.Palette, look Look) s.Color {
	switch look {
	case Working:
		return p.Info
	case Waiting:
		return p.Warning
	case Error:
		return p.Error
	case Done:
		return p.Success
	}
	return p.Muted
}

func Levels(look Look, step int64, held float64) (levels [9]float32, moving bool) {
	switch look {
	case Working:
		for i := range levels {
			distance := math.Hypot(float64(i%3-1), float64(i/3-1))
			t := float64(step)*stepMs/1000 - distance*lag
			levels[i] = float32(dim + (1-dim)*(0.5+0.5*math.Cos(2*math.Pi*t/rippleS)))
		}
		return levels, true
	case Waiting:
		level := float32(1)
		switch ((step % blinkSteps) + blinkSteps) % blinkSteps {
		case 0, 1, 4, 5:
			level = dip
		}
		for i := range levels {
			levels[i] = level
		}
		return levels, true
	}
	dots := shapes[look]
	bright := 1.0
	if look == Idle {
		bright = 0.6
	}
	for i := range levels {
		levels[i] = faint
	}
	for rank, dot := range dots {
		lit := math.Min(math.Max(held-float64(rank), 0), fade) / fade
		levels[dot] = float32(bright*lit + faint*(1-lit))
	}
	return levels, held < float64(len(dots)-1+fade)
}

func Still(look Look) [9]float32 {
	step := int64(0)
	if look == Waiting {
		step = 2
	}
	levels, _ := Levels(look, step, math.Inf(1))
	return levels
}

func View(app *state.App, ctx *ui.Context, look func() Look, since func() float64, size, dot, gap float32) ui.Element {
	return ui.Box().Style(
		s.Width(size), s.Height(size), s.NoShrink(true),
		s.TextColor(func() s.Color { return Color(app.Palette.Get(), look()) }),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		lk := look()
		color := Color(app.Palette.Peek(), lk)
		now := p.Now()
		step := now.UnixMilli() / stepMs
		held := math.Inf(1)
		if at := since(); at > 0 {
			held = math.Floor(math.Max(float64(now.UnixMilli())-at, 0) / stepMs)
		}
		levels, moving := Still(lk), false
		if !p.ReduceMotion() {
			levels, moving = Levels(lk, step, held)
		}
		total := dot*3 + gap*2
		ox, oy := r.X+(r.W-total)/2, r.Y+(r.H-total)/2
		for i, level := range levels {
			if lk == Done {
				level = max(level, doneFloor)
			}
			p.Fill(ui.Rect{
				X: ox + float32(i%3)*(dot+gap), Y: oy + float32(i/3)*(dot+gap), W: dot, H: dot,
			}, color.Alpha(level), dot/2)
		}
		hidden := ctx != nil && ctx.WindowHidden().Peek()
		if moving && !hidden && !r.Intersect(p.Visible()).Empty() {
			p.RepaintAfter(max(time.UnixMilli((step+1)*stepMs).Sub(now), time.Millisecond))
		}
	})
}
