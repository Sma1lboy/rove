package avatar

import (
	"math"
	"unicode/utf16"
)

const profileSamples = 64

var (
	tau    = math.Pi * 2
	angles = func() []float64 {
		out := make([]float64, profileSamples)
		for i := range out {
			out[i] = float64(i) / profileSamples * tau
		}
		return out
	}()
	shapeProfiles = buildShapes()
)

type pt struct{ x, y float64 }

type bodyShape struct {
	id    string
	radii []float64
	fit   plushFit
}

type plushFit struct {
	scale float64
	y     float64
	eyes  float64
}

var shapeFits = map[string]plushFit{
	"circle":    {scale: 1},
	"pebble":    {scale: 1.08},
	"squircle":  {scale: 1},
	"capsule":   {scale: 1.1},
	"triangle":  {scale: 1.06, y: 5},
	"hexagon":   {scale: 1},
	"cloud":     {scale: 1.11, y: -2},
	"droplet":   {scale: 1.22, y: -1, eyes: 0.8},
	"square":    {scale: 1},
	"diamond":   {scale: 1},
	"pentagon":  {scale: 1},
	"ghost":     {scale: 1.14},
	"jellyfish": {scale: 1.12, y: 3},
	"octopus":   {scale: 1.15, y: 3},
}

var shapeIDs = []string{
	"circle", "pebble", "squircle", "capsule", "triangle", "hexagon", "cloud",
	"droplet", "square", "diamond", "pentagon", "ghost", "jellyfish", "octopus",
}

var hairShape = map[string]string{
	"short": "circle", "long": "droplet", "bob": "squircle", "twin": "jellyfish",
	"spiky": "triangle", "pony": "capsule", "curly": "cloud", "bun": "pebble",
	"straight": "ghost", "side": "hexagon", "space": "octopus", "hawk": "diamond",
	"pixie": "pentagon", "helmet": "square",
}

var bodyColors = []string{
	"#8b5e3c", "#e8483f", "#f08a24", "#f0b429", "#3ecf8e",
	"#2fbfa0", "#3b93f0", "#8b5cf6", "#e152b0",
}

func buildShapes() map[string]*bodyShape {
	pebbleRaw := make([]float64, profileSamples)
	for i, a := range angles {
		pebbleRaw[i] = 1 + 0.075*math.Cos(2*a+0.5) + 0.035*math.Cos(3*a+2.1)
	}
	cloud := normalize(unionOfCirclesProfile([]circle{{-0.44, 0.2, 0.54}, {0.46, 0.2, 0.5}, {0.02, 0.3, 0.6}, {-0.24, -0.3, 0.48}, {0.3, -0.24, 0.44}}), 1.02)
	droplet := normalize(profileFromPolygon(hullOfCircles(0, 0.28, 0.66, 0, -0.96, 0.05), 0, 0), 1.04)
	ghost := normalize(maxProfiles(
		unionOfCirclesProfile([]circle{{0, -0.12, 0.8}}),
		rectProfile(-0.8, -0.12, 0.8, 0.62),
		unionOfCirclesProfile(hem(3, 0.54, 0.66, 0.27, 0)),
	), 1.1)
	jellyPoly := make([]pt, 41)
	for i := range jellyPoly {
		a := math.Pi + float64(i)/40*math.Pi
		jellyPoly[i] = pt{math.Cos(a) * 0.9, math.Sin(a)*0.86 + 0.18}
	}
	jellyfish := normalize(maxProfiles(
		profileFromPolygon(jellyPoly, 0, 0),
		rectProfile(-0.9, 0, 0.9, 0.3),
		unionOfCirclesProfile(hem(6, 0.72, 0.38, 0.17, 0.08)),
	), 1.1)
	octopus := normalize(maxProfiles(
		unionOfCirclesProfile([]circle{{0, -0.18, 0.78}}),
		rectProfile(-0.66, -0.1, 0.66, 0.5),
		unionOfCirclesProfile(hem(4, 0.78, 0.6, 0.22, 0.16)),
	), 1.1)
	capsule := profileFromPolygon(hullOfCircles(-0.42, 0, 0.62, 0.42, 0, 0.62), 0, 0)
	square := regularPolygonProfile(4, 1.2, 0.24, 45)
	circle64 := func(r float64) []float64 {
		out := make([]float64, profileSamples)
		for i := range out {
			out[i] = r
		}
		return out
	}
	radii := map[string][]float64{
		"circle":    circle64(1),
		"pebble":    normalize(pebbleRaw, 1.02),
		"squircle":  normalize(superellipseProfile(4.2), 1.15),
		"capsule":   capsule,
		"triangle":  regularPolygonProfile(3, 1.12, 0.34, -90),
		"hexagon":   regularPolygonProfile(6, 1.04, 0.26, 0),
		"cloud":     cloud,
		"droplet":   droplet,
		"square":    square,
		"diamond":   regularPolygonProfile(4, 1.14, 0.3, -90),
		"pentagon":  regularPolygonProfile(5, 1.08, 0.28, -90),
		"ghost":     ghost,
		"jellyfish": jellyfish,
		"octopus":   octopus,
	}
	out := make(map[string]*bodyShape, len(shapeIDs))
	for _, id := range shapeIDs {
		fit, ok := shapeFits[id]
		if !ok {
			fit = plushFit{scale: 1}
		}
		if fit.eyes == 0 {
			fit.eyes = 1
		}
		out[id] = &bodyShape{id: id, radii: radii[id], fit: fit}
	}
	return out
}

type circle struct{ x, y, r float64 }

func normalize(radii []float64, max float64) []float64 {
	peak := 0.0
	for _, r := range radii {
		if r > peak {
			peak = r
		}
	}
	if peak <= 0 {
		return radii
	}
	k := max / peak
	out := make([]float64, len(radii))
	for i, r := range radii {
		out[i] = r * k
	}
	return out
}

func maxProfiles(profiles ...[]float64) []float64 {
	out := make([]float64, profileSamples)
	for i := range profileSamples {
		for _, p := range profiles {
			if p[i] > out[i] {
				out[i] = p[i]
			}
		}
	}
	return out
}

func rectProfile(x0, y0, x1, y1 float64) []float64 {
	return profileFromPolygon([]pt{{x0, y0}, {x1, y0}, {x1, y1}, {x0, y1}}, 0, 0)
}

func hem(n int, half, y, r, lift float64) []circle {
	out := make([]circle, n)
	for i := range out {
		t := float64(i)/float64(n-1)*2 - 1
		out[i] = circle{t * half, y - lift*t*t, r}
	}
	return out
}

func profileFromPolygon(poly []pt, cx, cy float64) []float64 {
	out := make([]float64, profileSamples)
	n := len(poly)
	for k, a := range angles {
		dx, dy := math.Cos(a), math.Sin(a)
		best := 0.0
		for i := 0; i < n; i++ {
			p, q := poly[i], poly[(i+1)%n]
			ex, ey := q.x-p.x, q.y-p.y
			den := dx*ey - dy*ex
			if math.Abs(den) < 1e-9 {
				continue
			}
			px, py := p.x-cx, p.y-cy
			t := (px*ey - py*ex) / den
			u := (px*dy - py*dx) / den
			if t > best && u >= 0 && u <= 1 {
				best = t
			}
		}
		out[k] = best
	}
	return out
}

func hullOfCircles(x1, y1, r1, x2, y2, r2 float64) []pt {
	const steps = 96
	dx, dy := x2-x1, y2-y1
	dist := math.Hypot(dx, dy)
	if dist < 1e-6 {
		dist = 1e-6
	}
	base := math.Atan2(dy, dx)
	spread := math.Acos(clamp((r1-r2)/dist, -1, 1))
	out := make([]pt, 0, steps+2)
	for i := 0; i <= steps/2; i++ {
		a := base + spread + (tau-2*spread)*float64(i)/float64(steps/2)
		out = append(out, pt{x1 + math.Cos(a)*r1, y1 + math.Sin(a)*r1})
	}
	for i := 0; i <= steps/2; i++ {
		a := base - spread + 2*spread*float64(i)/float64(steps/2)
		out = append(out, pt{x2 + math.Cos(a)*r2, y2 + math.Sin(a)*r2})
	}
	return out
}

func superellipseProfile(n float64) []float64 {
	out := make([]float64, profileSamples)
	for i, a := range angles {
		c := math.Pow(math.Abs(math.Cos(a)), n)
		s := math.Pow(math.Abs(math.Sin(a)), n)
		out[i] = math.Pow(c+s, -1/n)
	}
	return out
}

func unionOfCirclesProfile(circles []circle) []float64 {
	out := make([]float64, profileSamples)
	for i, a := range angles {
		dx, dy := math.Cos(a), math.Sin(a)
		best := 0.0
		for _, c := range circles {
			b := dx*c.x + dy*c.y
			disc := b*b - (c.x*c.x + c.y*c.y - c.r*c.r)
			if disc < 0 {
				continue
			}
			t := b + math.Sqrt(disc)
			if t > best {
				best = t
			}
		}
		out[i] = best
	}
	return out
}

func regularPolygonProfile(sides int, radius, rc, rotDeg float64) []float64 {
	rot := rotDeg * math.Pi / 180
	verts := make([]pt, sides)
	for i := range verts {
		a := rot + float64(i)/float64(sides)*tau
		verts[i] = pt{math.Cos(a) * (radius - rc), math.Sin(a) * (radius - rc)}
	}
	return profileFromPolygon(roundedPolygon(verts, rc), 0, 0)
}

func roundedPolygon(verts []pt, rc float64) []pt {
	const arcSteps = 10
	n := len(verts)
	out := make([]pt, 0, n*(arcSteps+1))
	normal := func(a, b pt) float64 {
		dx, dy := b.x-a.x, b.y-a.y
		l := math.Hypot(dx, dy)
		if l == 0 {
			l = 1
		}
		return math.Atan2(-dx/l, dy/l)
	}
	for i := 0; i < n; i++ {
		prev, cur, next := verts[(i-1+n)%n], verts[i], verts[(i+1)%n]
		a0, a1 := normal(prev, cur), normal(cur, next)
		d := a1 - a0
		for d > math.Pi {
			d -= tau
		}
		for d < -math.Pi {
			d += tau
		}
		for k := 0; k <= arcSteps; k++ {
			a := a0 + d*float64(k)/arcSteps
			out = append(out, pt{cur.x + math.Cos(a)*rc, cur.y + math.Sin(a)*rc})
		}
	}
	return out
}

func radiusAtAngle(radii []float64, angle float64) float64 {
	n := len(radii)
	if n == 0 {
		return 1
	}
	t := math.Mod(angle/tau, 1)
	if t < 0 {
		t += 1
	}
	x := t * float64(n)
	i := int(math.Floor(x))
	if i >= n {
		i = n - 1
	}
	return lerp(radii[i], radii[(i+1)%n], x-float64(i))
}

func hashSeed(seed string) uint32 {
	h := uint32(2166136261)
	for _, r := range seed {
		if r > 0xffff {
			r, _ = utf16.EncodeRune(r)
		}
		h ^= uint32(r)
		h *= 16777619
	}
	return h
}

func botSeed(repo string) string {
	s := repo
	for len(s) > 0 && (s[len(s)-1] == '/' || s[len(s)-1] == '\\') {
		s = s[:len(s)-1]
	}
	i := -1
	for j := range len(s) {
		if s[j] == '/' || s[j] == '\\' {
			i = j
		}
	}
	if i >= 0 {
		s = s[i+1:]
	}
	if s == "" {
		return ""
	}
	return s
}
