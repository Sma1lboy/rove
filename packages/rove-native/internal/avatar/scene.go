package avatar

import "math"

type gazeLook struct {
	yaw, pitch, mix, wander float64
}

type sample struct {
	res   resolved
	pose  Pose
	from  Pose
	now   float64
	since float64
	rest  bool
	blink bool
	look  gazeLook
}

func morphOf(p Pose) float64 {
	switch p {
	case Working:
		return 0.4
	case Waiting:
		return 0.55
	case Done, Asleep:
		return 0.5
	}
	return 0.45
}

func poseWander(p Pose) float64 {
	if p == Asleep {
		return 0.15
	}
	return 0.4
}

func (s sample) progress() float64 {
	if s.rest || s.from == s.pose {
		return 1
	}
	return easeOutQuint(s.since / morphOf(s.pose))
}

func (s sample) visibility(of Pose) float64 {
	on, was := s.pose == of, s.from == of
	switch {
	case on && was, on && s.rest:
		return 1
	case on:
		return easeOutCubic(s.since / 0.3)
	case was && !s.rest:
		return 1 - easeOutQuint(s.since/morphOf(s.pose))
	}
	return 0
}

func blendFace(a, b expression, t float64) expression {
	if t >= 1 {
		return b
	}
	out := expression{id: b.id, gaze: gaze{lerp(a.gaze.yaw, b.gaze.yaw, t), lerp(a.gaze.pitch, b.gaze.pitch, t), lerp(a.gaze.roll, b.gaze.roll, t)}, split: lerp(a.split, b.split, t)}
	for i := range 2 {
		x, y := a.eyes[i], b.eyes[i]
		out.eyes[i] = eye(lerp(x.w, y.w, t), lerp(x.h, y.h, t), lerp(x.tilt, y.tilt, t), lerp(x.open, y.open, t))
	}
	return out
}

func (s sample) offset(face expression) pt {
	base := eyeOffset(s.res.shape, face, 0)
	if s.look.mix == 0 {
		return base
	}
	t := clamp(0.5+s.look.yaw/(2*(turnYaw-yawMax)), 0, 1)
	l, r := eyeOffset(s.res.shape, face, -1), eyeOffset(s.res.shape, face, 1)
	return pt{lerp(base.x, lerp(l.x, r.x, t), s.look.mix), lerp(base.y, lerp(l.y, r.y, t), s.look.mix)}
}

type shot struct {
	eyes, ghosts []eyePaint
	dots         []dot
	zs           []dot
	notif        *dot
}

type dot struct{ x, y, r, alpha float64 }

func (s sample) shot() shot {
	p := s.progress()
	face := s.res.faceFor(s.pose)
	off := s.offset(face)
	wander := poseWander(s.pose)
	if p < 1 {
		old := s.res.faceFor(s.from)
		was := s.offset(old)
		off = pt{lerp(was.x, off.x, p), lerp(was.y, off.y, p)}
		face = blendFace(old, face, p)
		wander = lerp(poseWander(s.from), wander, p)
	}
	if s.look.mix > 0 {
		wander = lerp(wander, s.look.wander, s.look.mix)
	}
	life := livelyAt(s.now, wander, s.blink)
	lid := life.lid
	if !s.rest && s.from != s.pose && s.pose != Idle && s.since < 0.2 && (s.pose == Working || s.pose == Waiting || s.pose == Done) {
		lid = math.Min(lid, math.Abs(s.since/0.2*2-1))
	}
	if s.pose == Asleep {
		lid = 1
	}
	g := face.gaze
	yaw, pitch := g.yaw, g.pitch
	switch {
	case s.pose == Working:
		yaw, pitch = lerp(yaw, 18, p), lerp(pitch, 22, p)
	case s.from == Working && p < 1:
		yaw, pitch = lerp(18, yaw, p), lerp(22, pitch, p)
	}
	yaw = lerp(yaw, s.look.yaw, s.look.mix) + life.dYaw
	pitch = lerp(pitch, s.look.pitch, s.look.mix) + life.dPitch
	if s.pose == Failed && !s.rest {
		yaw -= shakeYaw(s.since)
	}
	proj := face
	proj.gaze = gaze{yaw, pitch, g.roll + life.dRoll}
	offX, offY := life.driftX, life.driftY

	var out shot
	sleep := s.visibility(Asleep)
	pads := s.res.padsFor(s.pose)
	scale := s.res.eyeScale(s.pose)
	var eyes []eyePaint
	var used []int
	for i, e := range projectEyes(proj, s.res.shape.radii, 0, bodyRadius) {
		vis := eyeVisibility(e.depth)
		cfg := face.eyes[i]
		if vis <= 0 {
			continue
		}
		k := blinkScale(math.Min(lid, cfg.open))
		rest := blinkScale(cfg.open)
		w, h := cfg.w*bodyRadius, cfg.h*bodyRadius
		ep := eyePaint{
			x: e.x + (offX+off.x)*bodyRadius, y: e.y + (offY+off.y)*bodyRadius,
			a: e.a, b: e.b, c: e.c, d: e.d,
			seamB: e.b * k, seamD: e.d * k,
			w: w, h: h, alpha: vis, pad: pads[i], scale: 1, seam: sleep,
		}
		if rest < 1 {
			ep.w = w * math.Hypot(e.a, e.b*rest) / math.Hypot(e.a, e.b)
			ep.h = h * math.Hypot(e.c, e.d*rest) / math.Hypot(e.c, e.d)
		}
		if k < rest {
			const closed = 0.06
			short := math.Min(ep.w, ep.h)
			fringe := 30.0 / 205 * short
			ex, ey := 0.0, 0.0
			for _, m := range padPieces(ep.pad, ep.w, ep.h) {
				ex = max(ex, math.Abs(m.x), math.Abs(m.x+m.w))
				ey = max(ey, math.Abs(m.y), math.Abs(m.y+m.h))
			}
			r := short / 2
			full := math.Max(fringe, math.Hypot(ex-ep.w/2+r, ey-ep.h/2+r)-r)
			l := clamp((k-closed)/(rest-closed), 0, 1)
			ep.lid = &lidShape{l: l, hw: ep.w / 2, hh: ep.h / 2, r: r, margin: fringe + math.Pow(l, 8)*(full-fringe), soft: 0.1 * short}
		}
		eyes = append(eyes, ep)
		used = append(used, i)
	}
	grow := faceGrowth(eyes, scale)
	for j := range eyes {
		ep := &eyes[j]
		cfg := face.eyes[used[j]]
		seamW := cfg.w * bodyRadius
		ep.x += ep.pad.dx*bodyRadius + grow[j].x
		ep.y += ep.pad.dy*bodyRadius + grow[j].y
		ep.scale = scale
		if ep.lid != nil {
			ep.lid.cy = ep.y
		}
		if sleep > 0 {
			seam := *ep
			seam.w = seamW
			out.ghosts = append(out.ghosts, seam)
		}
		ep.alpha *= 1 - sleep
	}
	out.eyes = eyes
	if s.pose != s.from && p < 1 && (s.pose == Failed || s.from == Failed) {
		old := s.res.padsFor(s.from)
		fade := easeOutQuint(s.since / 0.45)
		n := len(out.eyes)
		for j := range n {
			ghost := out.eyes[j]
			ghost.pad = old[used[j]]
			ghost.alpha *= 1 - fade
			out.eyes[j].alpha *= fade
			out.eyes = append(out.eyes, ghost)
		}
	}

	if v := s.visibility(Working); v > 0.001 {
		for i, x := range [3]float64{-0.557, -0.013, 0.532} {
			k := dotPulse(s.now, i)
			out.dots = append(out.dots, dot{(0.62 + x*0.6) * bodyRadius, -1.3 * bodyRadius, 0.165 * 0.6 * (1 + 0.25*k) * (0.5 + 0.5*v) * bodyRadius, v * (0.55 + 0.45*k)})
		}
	}
	if sleep > 0.001 {
		for i := range 3 {
			u := math.Mod(s.now/3-float64(i)/3, 1)
			if u < 0 {
				u++
			}
			alpha := clamp(u/0.15, 0, 1) * clamp((1-u)/0.45, 0, 1) * sleep
			if alpha < 0.001 {
				continue
			}
			out.zs = append(out.zs, dot{(lerp(0.55, 1.25, u) + math.Sin(u*tau)*0.04) * bodyRadius, lerp(-0.74, -1.38, u) * bodyRadius, lerp(0.1, 0.2, u) * bodyRadius, alpha})
		}
	}
	grown := 0.0
	switch {
	case s.pose == Done:
		t := s.since
		pop := 1.0
		if !s.rest && t < 0.45 {
			q := clamp(t/0.45, 0, 1)
			pop = 1 + 0.14*math.Sin(q*math.Pi)*(1-q*0.35)
		}
		grown = 0.15 * pop * p
	case s.from == Done && p < 1:
		grown = 0.15 * (1 - p)
	}
	if grown > 0 {
		const angle = -42 * math.Pi / 180
		nx, ny := math.Cos(angle)*1.003, math.Sin(angle)*1.003
		fit := radiusAtAngle(s.res.shape.radii, math.Atan2(ny, nx))
		out.notif = &dot{(nx*fit + offX) * bodyRadius, (ny*fit + offY) * bodyRadius, grown * bodyRadius, 1}
	}
	return out
}

func (c canvas) compose(body []uint8, sh shot, ink [3]uint8, mark, halo [3]uint8) {
	copy(c.img.Pix, body)
	for _, e := range sh.eyes {
		c.eye(e)
	}
	for _, e := range sh.ghosts {
		c.seam(e)
	}
	if len(sh.dots) > 0 {
		ramp := rampFor(ink)
		for _, d := range sh.dots {
			c.ball(d.x, d.y, d.r, d.alpha, ramp)
		}
	}
	for _, z := range sh.zs {
		c.zee(z.x, z.y, z.r, z.alpha, mark)
	}
	if n := sh.notif; n != nil {
		r := n.r * 1.7
		c.disc(n.x, n.y, r+1.5, r+7, halo)
		c.ball(n.x, n.y, r, 1, rampFor(notifBlue))
	}
}

var notifBlue = [3]uint8{0x24, 0x96, 0xe8}
