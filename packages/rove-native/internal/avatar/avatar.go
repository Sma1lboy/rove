package avatar

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type Pose int

const (
	Idle Pose = iota
	Working
	Waiting
	Done
	Failed
	Asleep
)

type Look struct {
	Shape     string   `json:"shape,omitempty"`
	Color     string   `json:"color,omitempty"`
	Face      string   `json:"face,omitempty"`
	Character string   `json:"character,omitempty"`
	Hair      string   `json:"hair,omitempty"`
	Acc       []string `json:"acc,omitempty"`
}

type Props struct {
	Repo   string
	Look   Look
	Pose   Pose
	Size   float32
	Ring   s.Color
	Still  bool
	Lively bool
	Follow bool
	Start  time.Time
}

type plushCharacterPreset struct {
	shape string
	ink   string
	face  expression
}

var characters = map[string]plushCharacterPreset{
	"nexo":  {"squircle", "#e45206", expression{"nexo", gaze{1, -7, -1}, 16, [2]eyeCfg{eye(0.205, 0.43, -28, 1), eye(0.205, 0.43, 35, 1)}}},
	"vita":  {"hexagon", "#22c377", expression{"vita", gaze{-4, 5, 8}, 17, [2]eyeCfg{eye(0.27, 0.51, 3, 1), eye(0.49, 0.13, -4, 1)}}},
	"cloe":  {"triangle", "#df2986", expression{"cloe", gaze{3, 16, 0}, 20, [2]eyeCfg{eye(0.33, 0.12, 28, 1), eye(0.34, 0.11, -26, 1)}}},
	"malu":  {"circle", "#9a55ef", expression{"malu", gaze{9, 4, -8}, 15, [2]eyeCfg{eye(0.23, 0.42, -3, 1), eye(0.19, 0.18, 0, 1)}}},
	"yoshi": {"capsule", "#e94741", expression{"yoshi", gaze{11, 20, 2}, 18, [2]eyeCfg{eye(0.3, 0.16, 17, 1), eye(0.31, 0.15, -18, 1)}}},
	"fred":  {"hexagon", "#efb428", expression{"fred", gaze{7, -3, 0}, 21, [2]eyeCfg{eye(0.46, 0.5, 0, 1), eye(0.48, 0.5, 0, 1)}}},
}

var dealtFaces = []string{"attentive", "surprised", "excited", "curious"}
var narrowFaces = []string{"attentive", "curious"}

type resolved struct {
	shape *bodyShape
	ink   s.Color
	face  expression
}

func resolve(repo string, look Look) resolved {
	seed := botSeed(repo)
	h := hashSeed(seed)
	color := ""
	if validHex(look.Color) {
		color = normalizeHex(look.Color)
	}
	if color == "" {
		color = bodyColors[(h>>8)%uint32(len(bodyColors))]
	}
	shapeID := ""
	if validPart(look.Shape) && shapeProfiles[look.Shape] != nil {
		shapeID = look.Shape
	} else if mapped, ok := hairShape[look.Hair]; ok {
		shapeID = mapped
	} else {
		shapeID = shapeIDs[int(h)%len(shapeIDs)]
	}
	faceID := ""
	if containsID(faceIDs, look.Face) {
		faceID = look.Face
	}
	if containsID([]string{"nexo", "vita", "cloe", "malu", "yoshi", "fred"}, look.Character) {
		ch := characters[look.Character]
		shapeID = ch.shape
		if validHex(look.Color) {
			color = normalizeHex(look.Color)
		} else {
			color = ch.ink
		}
		face := ch.face
		if faceID != "" {
			face = expressions[faceID]
		}
		return resolved{shape: shapeProfiles[shapeID], ink: s.Hex(color), face: face}
	}
	if look.Character == "" && look.Shape == "" && look.Hair == "" && look.Face == "" && look.Color == "" && seed == "rove" {
		ch := characters["nexo"]
		return resolved{shape: shapeProfiles[ch.shape], ink: s.Hex(ch.ink), face: ch.face}
	}
	if faceID != "" {
		return resolved{shape: shapeProfiles[shapeID], ink: s.Hex(color), face: expressions[faceID]}
	}
	dealt := dealtFaces
	if shapeID == "droplet" {
		dealt = narrowFaces
	}
	face := expressions[dealt[int(hashSeed(shapeID+color))%len(dealt)]]
	return resolved{shape: shapeProfiles[shapeID], ink: s.Hex(color), face: face}
}

func View(props Props) ui.Element {
	size := props.Size
	if size <= 0 {
		size = 32
	}
	res := resolve(props.Repo, props.Look)
	painter := &state{props: props, res: res, size: size}
	el := ui.Box().Style(s.Width(func() float32 { return size }), s.Height(func() float32 { return size }), s.Shrink(0)).
		Role(ui.RoleImage)
	el = el.Draw(painter.draw)
	if props.Follow {
		el.OnPointerMove(func(x, y float32) {
			painter.px, painter.py = x/size, y/size
			painter.follow = true
			el.Repaint()
		}).OnHover(func(in bool) {
			if !in && painter.follow {
				painter.follow = false
				el.Repaint()
			}
		})
	}
	return el
}

type state struct {
	props  Props
	res    resolved
	size   float32
	origin time.Time
	px, py float32
	follow bool
}

func (a *state) draw(p *ui.Painter, r ui.Rect) {
	now := p.Now()
	if a.origin.IsZero() {
		a.origin = now
	}
	elapsed := now.Sub(a.origin).Seconds()
	if !a.props.Start.IsZero() {
		if d := now.Sub(a.props.Start).Seconds(); d > 0 {
			elapsed = d
		}
	}
	static := p.ReduceMotion() || a.props.Still
	if static {
		elapsed = 1
	}
	a.paint(p, r, elapsed, static)
	a.schedule(p, elapsed, static)
}

func (a *state) schedule(p *ui.Painter, elapsed float64, static bool) {
	if static {
		return
	}
	switch a.props.Pose {
	case Working:
		p.RepaintAfter(40 * time.Millisecond)
	case Waiting:
		p.RepaintAfter(blinkDelay(elapsed))
	case Idle:
		if a.props.Lively {
			p.RepaintAfter(blinkDelay(elapsed))
		}
	case Done:
		if elapsed < 0.55 {
			p.RepaintAfter(33 * time.Millisecond)
		}
	case Failed:
		if elapsed < 0.8 {
			p.RepaintAfter(33 * time.Millisecond)
		}
	}
}

func blinkDelay(t float64) time.Duration {
	if len(blinkTimes) == 0 {
		return time.Second
	}
	span := blinkTimes[len(blinkTimes)-1] + 1.9 - blinkTimes[0]
	phase := math.Mod(t, span)
	if phase < 0 {
		phase += span
	}
	for _, b := range blinkTimes {
		if phase >= b && phase < b+blinkDur {
			return 33 * time.Millisecond
		}
		if b > phase {
			d := (b - phase) * float64(time.Second)
			if d < 16*float64(time.Millisecond) {
				d = 16 * float64(time.Millisecond)
			}
			return time.Duration(d)
		}
	}
	return time.Second
}

func (a *state) paint(p *ui.Painter, r ui.Rect, t float64, static bool) {
	const viewBoxHalf = 158.0
	const boxFactor = 1.36
	u := float64(r.W) * boxFactor / (viewBoxHalf * 2) * a.res.shape.fit.scale
	cx := float64(r.X + r.W/2)
	cy := float64(r.Y+r.H/2) + a.res.shape.fit.y/100*float64(r.W)*boxFactor

	pose := a.props.Pose
	alive := pose != Working && pose != Asleep
	face := a.res.face
	switch pose {
	case Waiting:
		face = wideFace
	case Done:
		face = notifyFace
	case Failed:
		face = failedFace(face)
	}

	wander := 0.4
	if pose == Asleep {
		wander = 0.15
	}
	lid := 1.0
	var life liveliness
	if alive {
		life = livelyAt(t, wander, true)
		if static {
			life = liveliness{lid: 1, breath: 1}
		}
		lid = life.lid
	} else {
		life = liveliness{lid: 1, breath: 1}
	}
	g := face.gaze
	mix := 0.0
	lookYaw, lookPitch := 0.0, 0.0
	if a.props.Follow && a.follow && alive {
		mix = 1
		lookYaw = -26 + (clamp(float64(a.px), 0, 1)*2-1)*16
		lookPitch = 10 - (clamp(float64(a.py), 0, 1)*2-1)*13
	}
	gazeNow := gaze{
		yaw:   lerp(g.yaw, lookYaw, mix) + life.dYaw*(1-mix),
		pitch: lerp(g.pitch, lookPitch, mix) + life.dPitch*(1-mix),
		roll:  g.roll + life.dRoll*(1-mix),
	}
	if pose == Failed && !static && t < 0.8 {
		gazeNow.yaw += shakeYaw(t)
	}

	offX, offY := life.driftX, life.driftY
	breath := life.breath
	if pose == Asleep {
		breath = 1
	}
	if static {
		offX, offY = 0, 0
	}

	sx := func(x float64) float32 { return float32(cx + x*u) }
	sy := func(y float64) float32 { return float32(cy + y*u) }

	bodyPts := make([]pt, profileSamples)
	for i, ang := range angles {
		rad := a.res.shape.radii[i] * 100
		x := rad * math.Cos(ang)
		y := rad * math.Sin(ang) * breath
		bodyPts[i] = pt{x + offX*100, y + offY*100}
	}
	var bodyPath ui.Path
	traceClosed(&bodyPath, bodyPts, sx, sy)
	light := a.res.ink.Mix(s.Hex("#ffffff"), 0.34)
	dark := a.res.ink.Mix(s.Hex("#000000"), 0.3)
	p.FillPathGradient(&bodyPath, ui.LinearGradient{
		Stops: []ui.GradientStop{
			{Color: light, At: 0},
			{Color: a.res.ink, At: 0.46},
			{Color: dark, At: 1},
		},
		Angle: 135,
	})
	p.ClipPath(&bodyPath, func() {
		hr := float32(r.W) * 0.62
		hx := sx(-0.38 * 100)
		hy := sy(-0.5 * 100)
		p.FillRadialGradient(ui.Rect{X: hx - hr, Y: hy - hr, W: hr * 2, H: hr * 2}, ui.RadialGradient{
			Stops: []ui.GradientStop{
				{Color: s.RGBA(255, 255, 255, 0.3), At: 0},
				{Color: s.RGBA(255, 255, 255, 0), At: 1},
			},
		}, hr)
		sr := float32(r.W) * 0.78
		sx0 := sx(0.3 * 100)
		sy0 := sy(0.95 * 100)
		p.FillRadialGradient(ui.Rect{X: sx0 - sr, Y: sy0 - sr, W: sr * 2, H: sr * 2}, ui.RadialGradient{
			Stops: []ui.GradientStop{
				{Color: s.RGBA(0, 0, 0, 0.22), At: 0},
				{Color: s.RGBA(0, 0, 0, 0), At: 1},
			},
		}, sr)
	})
	p.StrokePath(&bodyPath, max(float32(1), float32(r.W)*0.03), dark.Alpha(0.4))

	paper := s.Hex("#f9f9f9")
	if alive && pose != Working {
		eyesFace := face
		eyesFace.gaze = gazeNow
		poses := projectEyes(eyesFace, a.res.shape.radii, 0, 100)
		for i := range 2 {
			e := poses[i]
			vis := eyeVisibility(e.depth)
			if vis <= 0.01 {
				continue
			}
			cfg := face.eyes[i]
			k := blinkScale(math.Min(lid, cfg.open))
			ma := e.a
			mb := e.b * k
			mc := e.c
			md := e.d * k
			ex := e.x + offX*100
			ey := e.y + offY*100
			hw, hh := cfg.w*100/2, cfg.h*100/2
			local := capsulePoints(hw, hh)
			screen := make([]pt, len(local))
			for j, q := range local {
				lx := ma*q.x + mc*q.y
				ly := mb*q.x + md*q.y
				screen[j] = pt{ex + lx, ey + ly}
			}
			var eyePath ui.Path
			traceClosed(&eyePath, screen, sx, sy)
			p.FillPath(&eyePath, paper.Alpha(float32(vis)))
		}
	}

	switch pose {
	case Working:
		const thinkX, thinkY, thinkScale = 0.62, -1.3, 0.6
		xs := [3]float64{-0.557, -0.013, 0.532}
		v := 1.0
		if !static && t < 0.3 {
			v = easeOutCubic(t / 0.3)
		}
		for i, dx := range xs {
			pulse := dotPulse(t, i)
			x := (thinkX + dx*thinkScale) * 100
			y := thinkY * 100
			rad := 0.165 * thinkScale * (1 + 0.25*pulse) * (0.5 + 0.5*v) * 100
			if rad <= 0.5 {
				continue
			}
			alpha := v * (0.55 + 0.45*pulse)
			px := sx(x) - float32(rad*u)
			py := sy(y) - float32(rad*u)
			p.Fill(ui.Rect{X: px, Y: py, W: float32(2 * rad * u), H: float32(2 * rad * u)}, a.res.ink.Alpha(float32(alpha)), float32(rad*u))
		}
	case Done:
		const notifAngle, notifDist = -42.0, 1.003
		pop := 1.0
		if !static && t < 0.45 {
			pp := clamp(t/0.45, 0, 1)
			pop = 1 + 0.14*math.Sin(pp*math.Pi)*(1-pp*0.35)
		}
		ang := notifAngle * math.Pi / 180
		nx, ny := math.Cos(ang)*notifDist, math.Sin(ang)*notifDist
		fitR := radiusAtAngle(a.res.shape.radii, math.Atan2(ny, nx))
		posX, posY := nx*fitR*100+offX*100, ny*fitR*100+offY*100
		rad := 0.15 * 100 * 1.7 * pop
		halo := rad + 8
		p.Fill(ui.Rect{X: sx(posX) - float32(halo*u), Y: sy(posY) - float32(halo*u), W: float32(2 * halo * u), H: float32(2 * halo * u)}, paper.Alpha(0.92), float32(halo*u))
		p.Fill(ui.Rect{X: sx(posX) - float32(rad*u), Y: sy(posY) - float32(rad*u), W: float32(2 * rad * u), H: float32(2 * rad * u)}, s.Hex("#2496e8"), float32(rad*u))
	case Asleep:
		zs := [3]float64{0.22, 0.55, 0.86}
		for _, z := range zs {
			alpha := clamp(z/0.15, 0, 1) * clamp((1-z)/0.45, 0, 1)
			if alpha <= 0.01 {
				continue
			}
			zx := (lerp(0.55, 1.25, z) + math.Sin(z*tau)*0.04) * 100
			zy := lerp(-0.74, -1.38, z) * 100
			size := lerp(0.1, 0.2, z) * 100
			h := size / 2
			var zp ui.Path
			zp.MoveTo(sx(zx-h), sy(zy-h)).LineTo(sx(zx+h), sy(zy-h)).LineTo(sx(zx-h), sy(zy+h)).LineTo(sx(zx+h), sy(zy+h))
			zp.Cap(ui.RoundCap).Join(ui.RoundJoin)
			p.StrokePath(&zp, float32(size*0.24*u), a.res.ink.Alpha(float32(alpha)))
		}
	}

	if badge := poseBadge(pose); badge != "" {
		bd := r.W * 0.36
		bx := r.X + r.W*0.78
		by := r.Y + r.H*0.22
		if a.props.Ring.IsSet() {
			p.Fill(ui.Rect{X: bx - bd/2 - 1.5, Y: by - bd/2 - 1.5, W: bd + 3, H: bd + 3}, a.props.Ring, (bd+3)/2)
		}
		bg, fg := badgeColors(pose)
		p.Fill(ui.Rect{X: bx - bd/2, Y: by - bd/2, W: bd, H: bd}, bg, bd/2)
		l := p.ShapeText(badge, s.Of(s.FontSize(bd*0.66), s.FontWeight(s.Bold)), 0)
		p.Text(l, bx-l.Width/2, by-l.Height/2, fg)
	}
}

func poseBadge(pose Pose) string {
	switch pose {
	case Waiting:
		return "?"
	case Failed:
		return "!"
	}
	return ""
}

func badgeColors(pose Pose) (s.Color, s.Color) {
	if pose == Failed {
		return s.Hex("#e5484d"), s.Hex("#ffffff")
	}
	return s.Hex("#f5c400"), s.Hex("#111111")
}

func shakeYaw(t float64) float64 {
	const shake = 0.8
	if t <= 0 || t >= shake {
		return 0
	}
	return 12 * math.Sin(2*tau*t/shake) * math.Sin(math.Pi*t/shake)
}

func failedFace(base expression) expression {
	sad := expressions["sad"]
	open := 1
	if base.eyes[1].w*base.eyes[1].h > base.eyes[0].w*base.eyes[0].h {
		open = 0
	}
	w := base.eyes[open].w
	h := base.eyes[open].h
	if ratio := w / h; ratio <= 0.6 || ratio >= 1.7 {
		h = w / failedAspect
	}
	return expression{
		id:    base.id + "-failed",
		gaze:  sad.gaze,
		split: base.split,
		eyes: [2]eyeCfg{
			{w: w, h: h, tilt: sad.eyes[0].tilt, open: 1},
			{w: w, h: h, tilt: sad.eyes[1].tilt, open: 1},
		},
	}
}

func capsulePoints(hw, hh float64) []pt {
	r := math.Min(hw, hh)
	if r <= 0 {
		r = 0.01
	}
	ax, ay := hw-r, hh-r
	const steps = 6
	out := make([]pt, 0, 4*(steps+1))
	corners := []struct {
		cx, cy, start float64
	}{
		{ax, -ay, -math.Pi / 2},
		{ax, ay, 0},
		{-ax, ay, math.Pi / 2},
		{-ax, -ay, math.Pi},
	}
	for _, c := range corners {
		for i := range steps + 1 {
			a := c.start + float64(i)/steps*(math.Pi/2)
			out = append(out, pt{c.cx + math.Cos(a)*r, c.cy + math.Sin(a)*r})
		}
	}
	return out
}

func traceClosed(path *ui.Path, pts []pt, sx, sy func(float64) float32) {
	n := len(pts)
	if n < 3 {
		return
	}
	path.MoveTo(sx(pts[0].x), sy(pts[0].y))
	const tension = 1.0 / 6.0
	for i := range n {
		p0 := pts[(i-1+n)%n]
		p1 := pts[i]
		p2 := pts[(i+1)%n]
		p3 := pts[(i+2)%n]
		c1x := p1.x + (p2.x-p0.x)*tension
		c1y := p1.y + (p2.y-p0.y)*tension
		c2x := p2.x - (p3.x-p1.x)*tension
		c2y := p2.y - (p3.y-p1.y)*tension
		path.CubeTo(sx(c1x), sy(c1y), sx(c2x), sy(c2y), sx(p2.x), sy(p2.y))
	}
	path.Close()
}

func dotPulse(t float64, index int) float64 {
	p := math.Mod((t-float64(index)*0.5)/1.5, 1)
	if p < 0 {
		p += 1
	}
	if p < 0.5 {
		return 0.5 - 0.5*math.Cos(2*p*tau)
	}
	return 0
}
