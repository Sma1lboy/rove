package newsession

import "math"

const (
	celestialCols   = 128
	celestialRows   = 80
	celestialNone   = 0
	celestialSubtle = 1
	celestialMuted  = 2
	celestialInk    = 3
	celestialAccent = 4
)

var celestialStars = [][3]float64{
	{6, 9, 0.3},
	{22, 68, 2.1},
	{37, 4, 4.0},
	{95, 7, 1.2},
	{118, 20, 3.3},
	{122, 62, 5.1},
	{11, 40, 2.8},
	{83, 75, 0.9},
}

var celestialBayer4 = [16]int{0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5}

func buildCelestialBayer() [64]float64 {
	var out [64]float64
	base := [4]int{0, 2, 3, 1}
	for i := 0; i < 64; i++ {
		x := i % 8
		y := i / 8
		a := celestialBayer4[(y&3)*4+(x&3)]
		b := base[(y>>2)*2+(x>>2)]
		out[i] = (float64(4*a+b) + 0.5) / 64
	}
	return out
}

var celestialBayer = buildCelestialBayer()

func celestialThreshold(col, row int) float64 {
	return celestialBayer[(row&7)*8+(col&7)]
}

var celestialGrid = buildCelestialGrid(7)

func buildCelestialGrid(t float64) [celestialRows * celestialCols]uint8 {
	var cells [celestialRows * celestialCols]uint8
	for _, star := range celestialStars {
		col := int(star[0])
		row := int(star[1])
		if math.Sin(t*0.8+star[2]) > -0.5 {
			cells[row*celestialCols+col] = celestialSubtle
		}
	}
	put := func(col, row int, ink uint8) {
		if col >= 0 && col < celestialCols && row >= 0 && row < celestialRows {
			cells[row*celestialCols+col] = ink
		}
	}
	const (
		cx     = celestialCols / 2.0
		cy     = celestialRows / 2.0
		radius = 25.0
		trail  = 1.9
	)
	limb := math.Pow(1-1.2/radius, 2)
	lx := -0.55 + 0.25*math.Sin(t*0.3)
	ly := -0.5
	lz := 0.67
	ll := math.Hypot(math.Hypot(lx, ly), lz)
	spin := t * 0.35
	sinS, cosS := math.Sin(spin), math.Cos(spin)
	const tilt = 0.4
	sinT, cosT := math.Sin(tilt), math.Cos(tilt)
	for row := 0; row < celestialRows; row++ {
		for col := 0; col < celestialCols; col++ {
			x := (float64(col) + 0.5 - cx) / radius
			y := (float64(row) + 0.5 - cy) / radius
			r2 := x*x + y*y
			if r2 >= 1 {
				continue
			}
			z := math.Sqrt(1 - r2)
			light := math.Max(0, (x*lx+y*ly+z*lz)/ll)
			xt := x*cosT + y*sinT
			yt := y*cosT - x*sinT
			lon := math.Atan2(xt*cosS+z*sinS, z*cosS-xt*sinS)
			lat := math.Asin(math.Max(-1, math.Min(1, yt)))
			band := 0.5 + 0.5*math.Sin(lat*9+1.3*math.Sin(lon*2+lat*3))
			if math.Pow(light, 0.75)*(0.4+0.6*band) > celestialThreshold(col, row) {
				ink := uint8(celestialMuted)
				if light > 0.4 {
					ink = celestialInk
				}
				put(col, row, ink)
			} else if r2 > limb {
				put(col, row, celestialSubtle)
			}
		}
	}
	orbits := []struct {
		radius float64
		lift   float64
		roll   float64
		speed  float64
		phase  float64
		ink    uint8
	}{
		{1.55, 0.3, -0.42, 0.9, 0.4, celestialAccent},
		{1.95, 0.22, 0.3, -0.55, 2.6, celestialInk},
		{2.4, 0.36, -0.12, 0.38, 4.4, celestialInk},
	}
	for _, orbit := range orbits {
		sinR, cosR := math.Sin(orbit.roll), math.Cos(orbit.roll)
		at := func(phi float64) (int, int, bool, bool) {
			ox := orbit.radius * math.Cos(phi)
			depth := orbit.radius * math.Sin(phi)
			oy := depth * orbit.lift
			x := ox*cosR - oy*sinR
			y := ox*sinR + oy*cosR
			over := x*x+y*y < 1
			if depth < 0 && over {
				return 0, 0, over, false
			}
			return int(math.Floor(cx + x*radius)), int(math.Floor(cy + y*radius)), over, true
		}
		dots := int(math.Round(math.Pi * orbit.radius * radius))
		for i := 0; i < dots; i++ {
			col, row, over, ok := at(float64(i) / float64(dots) * 2 * math.Pi)
			if ok && !over {
				put(col, row, celestialSubtle)
			}
		}
		head := orbit.phase + t*orbit.speed
		step := 0.5 / (orbit.radius * radius)
		dir := -1.0
		if orbit.speed < 0 {
			dir = 1.0
		}
		back := dir * step
		for k := trail / step; k >= 0; k-- {
			col, row, over, ok := at(head + k*back)
			if !ok || over {
				continue
			}
			for dy := -2; dy <= 2; dy++ {
				for dx := -2; dx <= 2; dx++ {
					put(col+dx, row+dy, celestialNone)
				}
			}
		}
		for k := trail / step; k > 0; k-- {
			col, row, over, ok := at(head + k*back)
			if !ok || over {
				continue
			}
			fade := 1 - (k*step)/trail
			if fade > celestialThreshold(col, row) {
				ink := uint8(celestialMuted)
				if fade > 0.6 {
					ink = orbit.ink
				}
				put(col, row, ink)
			}
		}
		col, row, _, ok := at(head)
		if ok {
			for dy := -1; dy <= 1; dy++ {
				for dx := -1; dx <= 1; dx++ {
					put(col+dx, row+dy, orbit.ink)
				}
			}
		}
	}
	return cells
}
