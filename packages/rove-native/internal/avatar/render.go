package avatar

import (
	"image"
	"math"
)

const (
	viewHalf   = 158.0
	viewSize   = 2 * viewHalf
	bodyRadius = 100.0
	ballSize   = 0.8
)

var seamColor = [3]uint8{0x1c, 0x1a, 0x1d}

type canvas struct {
	img *image.RGBA
	u   float64
}

func newCanvas(side int) canvas {
	return canvas{image.NewRGBA(image.Rect(0, 0, side, side)), float64(side) / viewSize}
}

func (c canvas) each(x0, y0, x1, y1 float64, fn func(vx, vy float64) (r, g, b, a float64)) {
	side := c.img.Rect.Dx()
	px0 := max(int(math.Floor((x0+viewHalf)*c.u)), 0)
	py0 := max(int(math.Floor((y0+viewHalf)*c.u)), 0)
	px1 := min(int(math.Ceil((x1+viewHalf)*c.u)), side)
	py1 := min(int(math.Ceil((y1+viewHalf)*c.u)), side)
	for py := py0; py < py1; py++ {
		vy := (float64(py)+0.5)/c.u - viewHalf
		for px := px0; px < px1; px++ {
			r, g, b, a := fn((float64(px)+0.5)/c.u-viewHalf, vy)
			if a <= 0.5 {
				continue
			}
			o := py*c.img.Stride + px*4
			k := 1 - a/255
			c.img.Pix[o] = uint8(min(r+float64(c.img.Pix[o])*k+0.5, 255))
			c.img.Pix[o+1] = uint8(min(g+float64(c.img.Pix[o+1])*k+0.5, 255))
			c.img.Pix[o+2] = uint8(min(b+float64(c.img.Pix[o+2])*k+0.5, 255))
			c.img.Pix[o+3] = uint8(min(a+float64(c.img.Pix[o+3])*k+0.5, 255))
		}
	}
}

type padPiece struct {
	alongY       bool
	x, y, w, h   float64
	start, width float64
}

const (
	stripLength = 0.5
	stripCount  = 3
)

func padPieces(p eyePad, w, h float64) []padPiece {
	short := math.Min(w, h)
	horizontal := w >= h
	e := (math.Max(w, h) - short) / 2
	sa, sb := p.kw*short, p.kh*short
	if !horizontal {
		sa, sb = sb, sa
	}
	l := stripLength * short
	total := sa + 2*l
	mk := func(a0, a1, i0, i1 float64) padPiece {
		if horizontal {
			return padPiece{false, a0, -sb / 2, a1 - a0, sb, i0 / total, (i1 - i0) / total}
		}
		return padPiece{true, -sb / 2, a0, sb, a1 - a0, i0 / total, (i1 - i0) / total}
	}
	var out []padPiece
	pair := func(a0, a1, i0, i1 float64) {
		out = append(out, mk(a0, a1, i0, i1), mk(-a1, -a0, total-i1, total-i0))
	}
	step := math.Max(l, e/stripCount)
	if step == l {
		pair(-e-sa/2, math.Min(-e+l, 0), 0, sa/2+math.Min(e, l))
	} else {
		pair(-e-sa/2, -e, 0, sa/2)
	}
	k := 0
	if step == l {
		k = 1
	}
	for ; float64(k)*step < e-1e-9*short; k++ {
		a0 := -e + float64(k)*step
		a1 := math.Min(a0+step, 0)
		i0 := sa/2 + float64(k%2)*l
		pair(a0, a1, i0, i0+(a1-a0)/step*l)
	}
	return out
}

type lidShape struct {
	cy, l, hw, hh, r, margin, soft float64
}

func (l lidShape) cover(lx, ly float64) float64 {
	qx := math.Abs(lx) - (l.hw - l.r)
	qy := math.Abs(ly) - (l.hh - l.r)
	d := math.Hypot(math.Max(qx, 0), math.Max(qy, 0)) + math.Min(math.Max(qx, qy), 0) - l.r
	return clamp(1-(d-l.margin)/l.soft, 0, 1)
}

type eyePaint struct {
	x, y         float64
	a, b, c, d   float64
	scale        float64
	w, h         float64
	alpha        float64
	pad          eyePad
	lid          *lidShape
	seam         float64
	seamB, seamD float64
}

func (c canvas) eye(e eyePaint) {
	det := e.a*e.d - e.c*e.b
	if math.Abs(det) < 1e-9 || e.alpha <= 0 || e.w <= 0 || e.h <= 0 || e.scale <= 0 {
		return
	}
	pieces := padPieces(e.pad, e.w, e.h)
	ex, ey := 0.0, 0.0
	for _, m := range pieces {
		ex = max(ex, math.Abs(m.x), math.Abs(m.x+m.w))
		ey = max(ey, math.Abs(m.y), math.Abs(m.y+m.h))
	}
	bx := (math.Abs(e.a)*ex + math.Abs(e.c)*ey) * e.scale
	by := (math.Abs(e.b)*ex + math.Abs(e.d)*ey) * e.scale
	ix, iy := asset(e.pad.name+"-x"), asset(e.pad.name+"-y")
	if len(ix.levels) == 0 || len(iy.levels) == 0 {
		return
	}
	pick := func(m *mips, along, extent float64) *image.RGBA {
		px := extent * e.scale * c.u
		if px <= 0 {
			px = 1
		}
		return m.level(along / px)
	}
	spanX := e.pad.kw*math.Min(e.w, e.h) + 2*stripLength*math.Min(e.w, e.h)
	imgX := pick(ix, float64(ix.levels[0].Rect.Dx()), spanX)
	spanY := e.pad.kh*math.Min(e.w, e.h) + 2*stripLength*math.Min(e.w, e.h)
	imgY := pick(iy, float64(iy.levels[0].Rect.Dy()), spanY)
	local := func(vx, vy float64) (float64, float64) {
		dx, dy := vx-e.x, vy-e.y
		return (e.d*dx - e.c*dy) / det / e.scale, (e.a*dy - e.b*dx) / det / e.scale
	}
	c.each(e.x-bx, e.y-by, e.x+bx, e.y+by, func(vx, vy float64) (float64, float64, float64, float64) {
		k := e.alpha
		if e.lid != nil {
			if e.lid.l <= 0.001 {
				return 0, 0, 0, 0
			}
			mx, my := local(vx, e.lid.cy+(vy-e.lid.cy)/e.lid.l)
			k *= e.lid.cover(mx, my)
			if k <= 0 {
				return 0, 0, 0, 0
			}
		}
		lx, ly := local(vx, vy)
		for _, m := range pieces {
			if lx < m.x || ly < m.y || lx >= m.x+m.w || ly >= m.y+m.h {
				continue
			}
			img, u, v := imgX, m.start+(lx-m.x)/m.w*m.width, (ly-m.y)/m.h
			if m.alongY {
				img, u, v = imgY, (lx-m.x)/m.w, m.start+(ly-m.y)/m.h*m.width
			}
			r, g, b, a := bilinear(img, u*float64(img.Rect.Dx()), v*float64(img.Rect.Dy()))
			return r * k, g * k, b * k, a * k
		}
		return 0, 0, 0, 0
	})
}

type segment struct{ x0, y0, x1, y1 float64 }

func segDist(x, y float64, s segment) float64 {
	dx, dy := s.x1-s.x0, s.y1-s.y0
	t := 0.0
	if l := dx*dx + dy*dy; l > 0 {
		t = clamp(((x-s.x0)*dx+(y-s.y0)*dy)/l, 0, 1)
	}
	return math.Hypot(x-s.x0-t*dx, y-s.y0-t*dy)
}

func (c canvas) stroke(segs []segment, width, x0, y0, x1, y1 float64, color [3]uint8, alpha float64, to func(x, y float64) (float64, float64), pxPer float64) {
	c.each(x0, y0, x1, y1, func(vx, vy float64) (float64, float64, float64, float64) {
		lx, ly := to(vx, vy)
		d := math.Inf(1)
		for _, s := range segs {
			d = math.Min(d, segDist(lx, ly, s))
		}
		a := clamp((width/2-d)*pxPer+0.5, 0, 1) * alpha
		return float64(color[0]) * a, float64(color[1]) * a, float64(color[2]) * a, a * 255
	})
}

func (c canvas) seam(e eyePaint) {
	det := e.a*e.seamD - e.c*e.seamB
	if math.Abs(det) < 1e-9 || e.seam <= 0 {
		return
	}
	var segs []segment
	px, py := -e.w/2, 0.0
	for i := 1; i <= 16; i++ {
		t := float64(i) / 16
		x := (1-t)*(1-t)*(-e.w/2) + t*t*(e.w/2)
		y := 2 * (1 - t) * t * e.w * 0.42
		segs = append(segs, segment{px, py, x, y})
		px, py = x, y
	}
	r := e.w * e.scale
	to := func(vx, vy float64) (float64, float64) {
		dx, dy := vx-e.x, vy-e.y
		return (e.seamD*dx - e.c*dy) / det / e.scale, (e.a*dy - e.seamB*dx) / det / e.scale
	}
	c.stroke(segs, e.w*0.2, e.x-r, e.y-r, e.x+r, e.y+r, seamColor, e.seam*e.alpha, to, c.u*e.scale*math.Sqrt(math.Abs(det)))
}

func (c canvas) zee(x, y, size, alpha float64, color [3]uint8) {
	h := size / 2
	segs := []segment{{x - h, y - h, x + h, y - h}, {x + h, y - h, x - h, y + h}, {x - h, y + h, x + h, y + h}}
	id := func(x, y float64) (float64, float64) { return x, y }
	c.stroke(segs, 7, x-size, y-size, x+size, y+size, color, alpha, id, c.u)
}

func (c canvas) ball(x, y, r, alpha float64, ramp *tintRamp) {
	if r <= 0 || alpha <= 0 {
		return
	}
	m := asset("ball")
	if len(m.levels) == 0 {
		return
	}
	half := r / ballSize
	img := m.level(float64(m.levels[0].Rect.Dx()) / (2 * half * c.u))
	k := float64(img.Rect.Dx()) / (2 * half)
	c.each(x-half, y-half, x+half, y+half, func(vx, vy float64) (float64, float64, float64, float64) {
		_, _, gray, a := 0.0, 0.0, 0.0, 0.0
		gray, _, _, a = bilinear(img, (vx-x+half)*k, (vy-y+half)*k)
		if a <= 0 {
			return 0, 0, 0, 0
		}
		t := ramp[min(int(gray*255/a), 255)]
		aa := a * alpha
		return t[0] * aa, t[1] * aa, t[2] * aa, aa
	})
}

func (c canvas) disc(x, y, inner, outer float64, color [3]uint8) {
	c.each(x-outer, y-outer, x+outer, y+outer, func(vx, vy float64) (float64, float64, float64, float64) {
		a := clamp((outer-math.Hypot(vx-x, vy-y))/(outer-inner), 0, 1)
		return float64(color[0]) * a, float64(color[1]) * a, float64(color[2]) * a, a * 255
	})
}

func warpBody(a, b *image.RGBA, ra, rb []float64, blend float64) *image.RGBA {
	side := a.Rect.Dx()
	if b.Rect.Dx() != side || len(ra) == 0 || len(rb) == 0 {
		return b
	}
	out := image.NewRGBA(a.Rect)
	h := float64(side) / 2
	for y := range side {
		for x := range side {
			qx, qy := (float64(x)+0.5-h)/h, (float64(y)+0.5-h)/h
			ang := math.Atan2(qy, qx)
			r1, r2 := radiusAtAngle(ra, ang), radiusAtAngle(rb, ang)
			r := lerp(r1, r2, blend)
			o := y*out.Stride + x*4
			p1, p2, p3, p4 := bilinear(a, qx*r1/r*h+h, qy*r1/r*h+h)
			n1, n2, n3, n4 := bilinear(b, qx*r2/r*h+h, qy*r2/r*h+h)
			out.Pix[o] = uint8(lerp(p1, n1, blend) + 0.5)
			out.Pix[o+1] = uint8(lerp(p2, n2, blend) + 0.5)
			out.Pix[o+2] = uint8(lerp(p3, n3, blend) + 0.5)
			out.Pix[o+3] = uint8(lerp(p4, n4, blend) + 0.5)
		}
	}
	return out
}
