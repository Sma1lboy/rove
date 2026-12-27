package workspace

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

// rove-web's ui/brand/dither-wave.tsx: one dithered rainbow ring over a
// session opened just after it was made.
const (
	waveFor   = 1600 * time.Millisecond
	waveFresh = 15 * time.Second
	waveCell  = 5
	waveDot   = waveCell - 2
)

var waveBayer = [16]float64{0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5}

var waveHues = func() (lut [360]s.Color) {
	const sat, light = 0.95, 0.62
	chroma := (1 - math.Abs(2*light-1)) * sat
	match := light - chroma/2
	for hue := range lut {
		sector := float64(hue) / 60
		second := chroma * (1 - math.Abs(math.Mod(sector, 2)-1))
		rgb := [6][3]float64{{chroma, second, 0}, {second, chroma, 0}, {0, chroma, second}, {0, second, chroma}, {second, 0, chroma}, {chroma, 0, second}}[int(sector)]
		byteOf := func(v float64) uint8 { return uint8(math.Round((v + match) * 255)) }
		lut[hue] = s.RGB(byteOf(rgb[0]), byteOf(rgb[1]), byteOf(rgb[2]))
	}
	return lut
}()

// sessionWave draws nothing unless the session is new and the setting is on,
// and asks for no frames once the ring has passed.
func (m *Model) sessionWave(app *state.App, taskID string) {
	row, ok := app.PeekRow(taskID)
	if !ok || m.waved[taskID] || !app.Prefs.Peek().SessionWave || isBotRow(app.Tasks.Peek(), taskID) {
		return
	}
	created, err := time.Parse(time.RFC3339, row.CreatedAt)
	if age := time.Since(created); err != nil || age < 0 || age >= waveFresh {
		return
	}
	if m.waved == nil {
		m.waved = map[string]bool{}
	}
	m.waved[taskID] = true
	on := ui.NewSignal(true)
	ui.Current().After(waveFor, func() { on.Set(false) })
	ui.Show(on.Get, func() {
		var start time.Time
		ui.Box().Style(s.Position(s.Absolute), s.Top(0), s.Right(0), s.Bottom(0), s.Left(0)).
			PassThrough(true).Draw(func(p *ui.Painter, r ui.Rect) {
			if p.ReduceMotion() {
				return
			}
			if start.IsZero() {
				start = p.Now()
			}
			at := float64(p.Now().Sub(start)) / float64(waveFor)
			if at >= 1 {
				return
			}
			drawWave(p, r, at)
			p.AnimationFrame()
		})
	}, func() {})
}

func drawWave(p *ui.Painter, r ui.Rect, at float64) {
	w, h := float64(r.W), float64(r.H)
	ox, oy := w/2, -40.0
	reach := max(math.Hypot(ox, h-oy), math.Hypot(w-ox, h-oy)) + 120
	front, fade, shift := at*reach*1.15, 1-at*at, int(at*240)
	const cutoff, bandWidth = 260, 90
	for y := 0; float64(y*waveCell) < h; y++ {
		py := float64(y * waveCell)
		for x := 0; float64(x*waveCell) < w; x++ {
			px := float64(x * waveCell)
			dist := math.Hypot(px-ox, py-oy)
			delta := dist - front
			if delta > cutoff {
				continue
			}
			lit := 0.18
			if delta >= -cutoff {
				band := delta / bandWidth
				lit = math.Exp(-band * band)
				if delta < 0 {
					lit += 0.18
				}
			}
			if lit*fade <= (waveBayer[(y&3)*4+(x&3)]+0.5)/16 {
				continue
			}
			hue := (int(dist*0.45) - shift) % 360
			if hue < 0 {
				hue += 360
			}
			p.Fill(ui.Rect{X: r.X + float32(px), Y: r.Y + float32(py), W: float32(min(waveDot, w-px)), H: float32(min(waveDot, h-py))}, waveHues[hue], 0)
		}
	}
}
