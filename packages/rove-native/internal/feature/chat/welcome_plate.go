package chat

import (
	"math"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const (
	wcCols   = 128
	wcRows   = 80
	wcNone   = 0
	wcSubtle = 1
	wcMuted  = 2
	wcInk    = 3
	wcAccent = 4
)

var wcStars = [][3]float64{
	{6, 9, 0.3}, {22, 68, 2.1}, {37, 4, 4.0}, {95, 7, 1.2},
	{118, 20, 3.3}, {122, 62, 5.1}, {11, 40, 2.8}, {83, 75, 0.9},
}

var wcBayer4 = [16]int{0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5}

func buildWelcomeBayer() [64]float64 {
	var out [64]float64
	base := [4]int{0, 2, 3, 1}
	for i := 0; i < 64; i++ {
		x := i % 8
		y := i / 8
		a := wcBayer4[(y&3)*4+(x&3)]
		b := base[(y>>2)*2+(x>>2)]
		out[i] = (float64(4*a+b) + 0.5) / 64
	}
	return out
}

var welcomeBayer = buildWelcomeBayer()

func welcomeThreshold(col, row int) float64 {
	return welcomeBayer[(row&7)*8+(col&7)]
}

func buildWelcomeRings(t float64) [wcRows * wcCols]uint8 {
	var cells [wcRows * wcCols]uint8
	for _, star := range wcStars {
		col, row := int(star[0]), int(star[1])
		if math.Sin(t*0.8+star[2]) > -0.5 {
			cells[row*wcCols+col] = wcSubtle
		}
	}
	const (
		tilt = -0.38
		open = 0.3
	)
	cos, sin := math.Cos(tilt), math.Sin(tilt)
	phase := t * 0.21
	moonU := 55 * math.Cos(phase)
	moonV := 21 * math.Sin(phase)
	moonX := moonU*cos - moonV*sin
	moonY := moonU*sin + moonV*cos
	abs := func(v float64) float64 {
		if v < 0 {
			return -v
		}
		return v
	}
	for row := 0; row < wcRows; row++ {
		for col := 0; col < wcCols; col++ {
			i := row*wcCols + col
			x := float64(col) + 0.5 - wcCols/2
			y := float64(row) + 0.5 - wcRows/2
			u := x*cos + y*sin
			v := y*cos - x*sin
			dither := welcomeThreshold(col, row)
			disk := (u*u + v*v) / (21 * 21)
			if disk < 1 {
				z := math.Sqrt(1 - disk)
				light := math.Max(0, -0.57*u/21-0.68*v/21+0.56*z)
				latitude := v/21 + 0.17*z
				belts := 0.73 + 0.23*math.Cos(latitude*18+0.5*math.Sin(phase+u/9))
				if light*belts > dither {
					cells[i] = wcInk
				} else if disk > 0.94 && dither < 0.68 {
					cells[i] = wcSubtle
				} else {
					cells[i] = wcNone
				}
			}
			radius := math.Hypot(u, v/open)
			if radius >= 28 && radius < 53 && (disk >= 1 || v > 0) {
				bands := 0.61 + 0.29*math.Cos(radius*1.4) + 0.1*math.Sin(radius*3-phase)
				shade := 1.0
				if u > 10 && v < 0 && abs(v) < 7 {
					shade = 0.32
				}
				gap := radius > 41.5 && radius < 44.5
				density := bands * shade
				if radius < 31 || radius > 49 {
					density *= 0.55
				}
				if gap {
					density = 0
				}
				glint := radius > 45 && radius < 47 && u < -8 && v > 0
				if density > dither {
					if glint {
						cells[i] = wcAccent
					} else if v > 0 {
						cells[i] = wcInk
					} else {
						cells[i] = wcMuted
					}
				} else {
					cells[i] = wcNone
				}
			}
			moon := math.Hypot(x-moonX, y-moonY)
			if moon < 2 && (disk >= 1 || moonV > 0) {
				if moon < 1.45 {
					cells[i] = wcAccent
				} else {
					cells[i] = wcMuted
				}
			}
		}
	}
	return cells
}

var welcomeRings = buildWelcomeRings(7)

func welcomePlate(app *state.App) {
	ui.Box().Style(
		s.Width(384), s.Height(240), s.MarginBottom(12), s.MaxWidth(s.Percent(100)),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Peek()
		colors := [5]s.Color{s.Transparent, pal.Subtle, pal.Muted, pal.Ink, pal.Accent}
		cellW := r.W / wcCols
		cellH := r.H / wcRows
		dotW := cellW * 2 / 3
		dotH := cellH * 2 / 3
		for row := 0; row < wcRows; row++ {
			base := row * wcCols
			for col := 0; col < wcCols; col++ {
				ink := welcomeRings[base+col]
				if ink == wcNone {
					continue
				}
				p.Fill(ui.Rect{
					X: r.X + float32(col)*cellW,
					Y: r.Y + float32(row)*cellH,
					W: dotW, H: dotH,
				}, colors[ink], 0)
			}
		}
	})
}
