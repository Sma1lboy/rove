package avatar

import (
	"math"
	"strconv"
	"sync"
)

const (
	yawMax       = 16.0
	pitchMax     = 13.0
	pitchRest    = 10.0
	turnYaw      = 26.0
	yawDrift     = 5.5 + 1.6
	pitchDrift   = 4.2 + 1.3
	eyePadding   = 0.035
	offsetArcs   = 16
	offsetPasses = 8
)

var offsets sync.Map

func eyeOffset(shape *bodyShape, face expression, direction int) pt {
	key := shape.id + " " + face.id + " " + strconv.Itoa(direction)
	for _, e := range face.eyes {
		key += " " + strconv.FormatFloat(e.w, 'f', 3, 64) + strconv.FormatFloat(e.h, 'f', 3, 64)
	}
	if v, ok := offsets.Load(key); ok {
		return v.(pt)
	}
	center, height := face.gaze.yaw, face.gaze.pitch
	dx, dy := yawDrift, pitchDrift
	if direction != 0 {
		center, height, dx, dy = float64(direction)*turnYaw, pitchRest, yawMax, pitchMax
	}
	var points []pt
	for _, yaw := range []float64{center - dx, center, center + dx} {
		for _, pitch := range []float64{height - dy, height, height + dy} {
			f := face
			f.gaze = gaze{yaw, pitch, face.gaze.roll}
			for i, e := range projectEyes(f, shape.radii, 0, 1) {
				if eyeVisibility(e.depth) == 0 {
					continue
				}
				w, h := f.eyes[i].w, f.eyes[i].h
				r := math.Min(w, h) / 2
				for j := range offsetArcs {
					t := tau * (float64(j) + 0.5) / offsetArcs
					u, v := math.Cos(t), math.Sin(t)
					x := r*u + math.Copysign(w/2-r, u)
					y := r*v + math.Copysign(h/2-r, v)
					points = append(points, pt{e.x + e.a*x + e.c*y, e.y + e.b*x + e.d*y})
				}
			}
		}
	}
	var out pt
	for range offsetPasses {
		moved := false
		for _, p := range points {
			px, py := p.x+out.x, p.y+out.y
			d := math.Hypot(px, py)
			limit := math.Max(0, radiusAtAngle(shape.radii, math.Atan2(py, px))-eyePadding)
			if d > limit+1e-5 {
				excess := (d - limit) / d
				out.x -= px * excess
				out.y -= py * excess
				moved = true
			}
		}
		if !moved {
			break
		}
	}
	offsets.Store(key, out)
	return out
}

func faceGrowth(eyes []eyePaint, scale float64) []pt {
	out := make([]pt, len(eyes))
	if scale == 1 || len(eyes) == 0 {
		return out
	}
	fx, fy := 0.0, 0.0
	for _, e := range eyes {
		fx += e.x / float64(len(eyes))
		fy += e.y / float64(len(eyes))
	}
	d := math.Hypot(fx, fy)
	if d < 1e-6 {
		return out
	}
	ux, uy := fx/d, fy/d
	edge := math.Inf(-1)
	for _, e := range eyes {
		extent := math.Hypot(e.w/2*(e.a*ux+e.seamB*uy), e.h/2*(e.c*ux+e.seamD*uy))
		edge = math.Max(edge, e.x*ux+e.y*uy+extent)
	}
	ax, ay := fx+(edge-d)*ux, fy+(edge-d)*uy
	for i, e := range eyes {
		out[i] = pt{(scale - 1) * (e.x - ax), (scale - 1) * (e.y - ay)}
	}
	return out
}
