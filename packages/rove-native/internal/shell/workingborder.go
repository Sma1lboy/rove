package shell

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

const (
	workingBorderWidth   float32 = 1.5
	workingBorderCycleMs int64   = 3000
	workingBorderFrame           = 50 * time.Millisecond
)

func running(rows []bridge.TaskRow, id string) bool {
	for _, task := range rows {
		if task.ID == id {
			return task.RowStatus != nil && task.RowStatus.Kind == "running"
		}
	}
	return false
}

func workingBorderActive(app *state.App, reg *feature.Registry) bool {
	return chatPageActive(app, reg) && running(app.Tasks.Get(), app.Selected.Get())
}

func workingBorderBox(app *state.App, ctx *ui.Context) ui.Element {
	return ui.Box().PassThrough(true).Style(
		s.Position(s.Absolute), s.Top(0), s.Left(0), s.Right(0), s.Bottom(0), s.ZIndex(5),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		workingBorderDraw(p, r, app, ctx)
	})
}

func workingBorderColor(accent, partner s.Color, pos, phase float32) s.Color {
	wave := 0.5 - 0.5*float32(math.Cos(2*math.Pi*float64(pos*3-phase)))
	return accent.Mix(partner, wave*0.85)
}

func colorGap(a, b s.Color) int {
	abs := func(v int) int { return max(v, -v) }
	return abs(int(a.R)-int(b.R)) + abs(int(a.G)-int(b.G)) + abs(int(a.B)-int(b.B))
}

func workingBorderDraw(p *ui.Painter, r ui.Rect, app *state.App, ctx *ui.Context) {
	if r.W < 4 || r.H < 4 || !running(app.Tasks.Peek(), app.Selected.Peek()) {
		return
	}
	pref := app.Prefs.Peek()
	pal := app.Palette.Peek()
	accent := pal.Accent
	partner := pal.Info
	if !partner.IsSet() || colorGap(accent, partner) < 24 {
		partner = pal.Success
	}
	if !partner.IsSet() || colorGap(accent, partner) < 24 {
		partner = pal.Warning
	}
	hidden := ctx != nil && ctx.WindowHidden().Peek()
	visible := !r.Intersect(p.Visible()).Empty()
	animated := pref.WorkingBorder != "still" && !p.ReduceMotion()
	var phase float32
	if animated {
		phase = float32(float64(p.Now().UnixMilli()%workingBorderCycleMs) / float64(workingBorderCycleMs))
	}
	const stopCount = 12
	var stops [stopCount]ui.GradientStop
	fillSide := func(rect ui.Rect, angle, from, to float32) {
		for i := range stops {
			t := float32(i) / float32(stopCount-1)
			pos := from + (to-from)*t
			stops[i] = ui.GradientStop{
				Color: workingBorderColor(accent, partner, pos, phase),
				At:    t,
			}
		}
		p.FillGradient(rect, ui.LinearGradient{Stops: stops[:]}, 0)
	}
	w := workingBorderWidth
	x, y := r.X, r.Y
	right := r.X + r.W - w
	bottom := r.Y + r.H - w
	fillSide(ui.Rect{X: x, Y: y, W: r.W, H: w}, 90, 0, 0.25)
	fillSide(ui.Rect{X: right, Y: y + w, W: w, H: r.H - 2*w}, 180, 0.25, 0.5)
	fillSide(ui.Rect{X: x, Y: bottom, W: r.W, H: w}, 270, 0.5, 0.75)
	fillSide(ui.Rect{X: x, Y: y + w, W: w, H: r.H - 2*w}, 0, 0.75, 1)
	if animated && visible && !hidden {
		p.RepaintAfter(workingBorderFrame)
	}
}
