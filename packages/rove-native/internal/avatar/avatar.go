package avatar

import (
	"image"
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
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

const NapAfter = 30 * time.Minute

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
	Muted  s.Color
	Still  bool
	Lively bool
	Follow bool
	Start  time.Time
	NapAt  time.Time
	NoNap  bool
}

func View(props Props) ui.Element {
	return newState(props).element()
}

func Pat(pal theme.Palette, props Props) ui.Element {
	if !props.Ring.IsSet() {
		props.Ring = pal.Paper
	}
	if !props.Muted.IsSet() {
		props.Muted = pal.Muted
	}
	a := newState(props)
	a.pats, a.heart = true, pal.Error
	el := a.element()
	label := func() string { return i18n.T("avatar.pat") }
	return el.Key("avatar-pat").Role(ui.RoleButton).Label(label).Focusable().
		Style(s.Radius(999), s.Cursor(s.CursorPointer)).
		OnClick(func() {
			a.patted = true
			el.Repaint()
		})
}

type state struct {
	props  Props
	res    resolved
	size   float32
	origin time.Time

	px, py        float32
	movedAt       time.Time
	moved, patted bool
	mix, yaw, pt  float64
	steppedAt     time.Time
	pats          bool
	patAt         time.Time
	heart         s.Color
	bitmap        *ui.Bitmap
	scratch       canvas
}

func newState(props Props) *state {
	size := props.Size
	if size <= 0 {
		size = 32
	}
	return &state{props: props, res: resolve(props.Repo, props.Look), size: size}
}

func (a *state) element() ui.Element {
	size := a.size
	el := ui.Box().Style(s.Width(size), s.Height(size), s.Shrink(0)).Role(ui.RoleImage)
	el = el.Draw(a.draw)
	if a.props.Follow {
		el.OnPointerMove(func(x, y float32) {
			a.px, a.py = x/size, y/size
			a.moved = true
			el.Repaint()
		})
	}
	return el
}

var epoch = time.Now()

func (a *state) pose(now time.Time) (Pose, time.Duration) {
	p := a.props.Pose
	if p != Idle || a.props.NoNap {
		return p, 0
	}
	at := a.props.NapAt
	if at.IsZero() {
		if a.props.Start.IsZero() {
			return p, 0
		}
		at = a.props.Start.Add(NapAfter)
	}
	if left := at.Sub(now); left > 0 {
		return p, left
	}
	return Asleep, 0
}

type poseMemo struct {
	pose, from Pose
	at         time.Time
}

type bodyMemo struct {
	res, from resolved
	at        time.Time
}

type memoKey struct {
	repo  string
	size  float32
	ring  s.Color
	shape string
}

var (
	poses  = map[memoKey]poseMemo{}
	warps  = map[memoKey]bodyMemo{}
	frames = map[frameKey]*ui.Bitmap{}
)

type frameKey struct {
	file, shape, face string
	ink, mark, halo   [3]uint8
	pose              Pose
	side              int
	now               float64
}

func (a *state) transition(pose Pose, now time.Time) (Pose, float64) {
	if len(poses) > 512 {
		clear(poses)
	}
	k := memoKey{a.props.Repo, a.size, a.props.Ring, a.res.file}
	m, ok := poses[k]
	switch {
	case !ok:
		m = poseMemo{pose, pose, time.Time{}}
	case m.pose != pose:
		from := m.pose
		if now.Sub(m.at) < time.Second {
			from = pose
		}
		m = poseMemo{pose, from, now}
	}
	poses[k] = m
	since := now.Sub(m.at).Seconds()
	if m.from == pose || since >= morphOf(pose) {
		return pose, since
	}
	return m.from, since
}

func (a *state) warp(now time.Time) (resolved, float64) {
	if !a.props.Follow {
		return a.res, 1
	}
	k := memoKey{"", a.size, a.props.Ring, ""}
	m, ok := warps[k]
	switch {
	case !ok:
		m = bodyMemo{a.res, a.res, time.Time{}}
	case m.res.file != a.res.file || m.res.ink != a.res.ink:
		m = bodyMemo{a.res, m.res, now}
	}
	warps[k] = m
	t := now.Sub(m.at).Seconds() / 0.45
	if t >= 1 {
		return a.res, 1
	}
	return m.from, easeOutQuint(t)
}

func (a *state) aim(now time.Time, pose Pose) (gazeLook, bool) {
	following := a.props.Follow && pose == Idle && !a.movedAt.IsZero() && now.Sub(a.movedAt) < 2*time.Second
	dt := now.Sub(a.steppedAt).Seconds()
	a.steppedAt = now
	if dt > 0.064 {
		dt = 0.064
	}
	k := 1 - math.Exp(-dt/0.07)
	target := 0.0
	if following {
		target = 1
		nx, ny := clamp(float64(a.px)-0.5, -1, 1), clamp(float64(a.py)-0.5, -1, 1)
		yaw, pitch := -turnYaw+nx*yawMax, pitchRest-ny*pitchMax
		if a.mix == 0 {
			a.yaw, a.pt = yaw, pitch
		}
		a.yaw, a.pt = lerp(a.yaw, yaw, k), lerp(a.pt, pitch, k)
	}
	a.mix = lerp(a.mix, target, k)
	if !following && a.mix < 0.002 {
		a.mix = 0
	}
	wander := 0.4
	if following {
		wander = 0
	}
	return gazeLook{a.yaw, a.pt, a.mix, wander}, following || a.mix > 0
}

func (a *state) draw(p *ui.Painter, r ui.Rect) {
	now := p.Now()
	if a.origin.IsZero() {
		a.origin = now
	}
	if a.moved {
		a.movedAt, a.moved = now, false
	}
	if a.patted {
		a.patAt, a.patted = now, false
	}
	reduced := p.ReduceMotion()
	static := reduced || a.props.Still
	pose, nap := a.pose(now)
	if nap > 0 {
		p.RepaintAfter(nap)
	}
	sm := sample{res: a.res, pose: pose, from: pose, now: 1, since: 3600, rest: true}
	warpFrom, warp := a.res, 1.0
	following := false
	if !static {
		from, since := a.transition(pose, now)
		sm.from = from
		sm.now = a.res.phase + now.Sub(epoch).Seconds()
		sm.since = since
		if !a.props.Start.IsZero() {
			sm.since = now.Sub(a.props.Start).Seconds()
			if from != pose {
				sm.since = since
			}
		} else if from == pose {
			sm.since = now.Sub(a.origin).Seconds()
		}
		sm.blink = true
		sm.rest = false
		warpFrom, warp = a.warp(now)
		sm.look, following = a.aim(now, pose)
	}
	morphing := !static && sm.from != pose && sm.since < morphOf(pose)
	paused := static || (pose == Idle || pose == Asleep) && !morphing && !following
	if paused {
		sm.rest = true
		if !static {
			sm.now = a.res.phase
			sm.from = pose
		}
	}
	a.paint(p, r, sm, warpFrom, warp)
	switch {
	case morphing || following || warp < 1:
		p.AnimationFrame()
	case !paused:
		p.RepaintAfter(time.Second / 24)
	}
}

func rgb(c s.Color, fallback s.Color, theme *ui.Theme) [3]uint8 {
	if !c.IsSet() {
		c = fallback
	}
	c = theme.Resolve(c)
	return [3]uint8{c.R, c.G, c.B}
}

var patKeys = [...][2]float64{{1, 1}, {1.08, 0.84}, {0.97, 1.04}, {1.04, 0.92}, {1, 1}}

func easeOut(t float64) float64 {
	lo, hi := 0.0, 1.0
	for range 24 {
		m := (lo + hi) / 2
		if 3*(1-m)*m*m*0.58+m*m*m < t {
			lo = m
		} else {
			hi = m
		}
	}
	m := (lo + hi) / 2
	return 3*(1-m)*m*m + m*m*m
}

func patScale(t float64) (float64, float64) {
	x := easeOut(clamp(t, 0, 1)) * float64(len(patKeys)-1)
	i := min(int(x), len(patKeys)-2)
	k := x - float64(i)
	return lerp(patKeys[i][0], patKeys[i+1][0], k), lerp(patKeys[i][1], patKeys[i+1][1], k)
}

func (a *state) paint(p *ui.Painter, r ui.Rect, sm sample, warpFrom resolved, warp float64) {
	fit := a.res.fit()
	const plushBox = 1.36
	side := float64(r.W) * plushBox * fit.scale
	scale := float64(p.Scale())
	px := int(math.Round(side * scale))
	if px < 4 || px > 1024 {
		return
	}
	mark := rgb(a.props.Muted, p.Theme().TextMuted, p.Theme())
	halo := rgb(a.props.Ring, p.Theme().Background, p.Theme())
	body := bodyImage(bodyKey{a.res.file, a.res.ink, a.res.tinted, px})

	var bm *ui.Bitmap
	static := sm.rest && sm.from == sm.pose && sm.look.mix == 0 && warp >= 1
	key := frameKey{a.res.file, a.res.shape.id, a.res.faceFor(sm.pose).id, a.res.ink, mark, halo, sm.pose, px, sm.now}
	if static {
		bm = frames[key]
	}
	if bm == nil {
		if a.scratch.img == nil || a.scratch.img.Rect.Dx() != px {
			a.scratch, a.bitmap = newCanvas(px), nil
		}
		pix := body.Pix
		if warp < 1 {
			old := bodyImage(bodyKey{warpFrom.file, warpFrom.ink, warpFrom.tinted, px})
			pix = warpBody(old, body, warpFrom.shape.radii, a.res.shape.radii, warp).Pix
		}
		a.scratch.compose(pix, sm.shot(), a.res.ink, mark, halo)
		switch {
		case static:
			img := image.NewRGBA(a.scratch.img.Rect)
			copy(img.Pix, a.scratch.img.Pix)
			bm = ui.NewBitmap(img)
			if len(frames) >= 160 {
				clear(frames)
			}
			frames[key] = bm
		case a.bitmap == nil:
			a.bitmap = ui.NewBitmap(a.scratch.img)
			bm = a.bitmap
		default:
			a.bitmap.Update(a.scratch.img)
			bm = a.bitmap
		}
	}

	w := float32(float64(px) / scale)
	dst := ui.Rect{X: r.X + r.W/2 - w/2, Y: r.Y + r.H/2 - w/2 + float32(fit.y/100*float64(r.W)*plushBox), W: w, H: w}
	sx, sy, lift := 1.0, 1.0, 1.0
	pat := -1.0
	if !a.patAt.IsZero() {
		t := p.Now().Sub(a.patAt).Seconds()
		if t < 0.7 {
			pat = t
			p.AnimationFrame()
		} else {
			a.patAt = time.Time{}
		}
	}
	if pat >= 0 && !p.ReduceMotion() {
		sx, sy = patScale(pat / 0.52)
	}
	if a.pats && p.Hovered() && !p.ReduceMotion() {
		lift = 1.04
	}
	cx, cy, bottom := float64(r.X+r.W/2), float64(r.Y+r.H/2), float64(r.Y+r.H)
	place := func(q ui.Rect) ui.Rect {
		x0 := cx + (float64(q.X)-cx)*sx
		y0 := bottom + (float64(q.Y)-bottom)*sy
		x0, y0 = cx+(x0-cx)*lift, cy+(y0-cy)*lift
		return ui.Rect{X: float32(x0), Y: float32(y0), W: float32(float64(q.W) * sx * lift), H: float32(float64(q.H) * sy * lift)}
	}
	p.ImageRegion(bm, ui.Rect{}, place(dst))
	a.badge(p, r, sm, place)
	if pat >= 0 {
		a.heartAt(p, r, pat/0.7)
	}
}

var heartSVG = ui.MustParseSVG([]byte(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M6.979 3.074a6 6 0 0 1 4.988 1.425l.037 .033l.034 -.03a6 6 0 0 1 4.733 -1.44l.246 .036a6 6 0 0 1 3.364 10.008l-.18 .185l-.048 .041l-7.45 7.379a1 1 0 0 1 -1.313 .082l-.094 -.082l-7.493 -7.422a6 6 0 0 1 3.176 -10.215z"/></svg>`))

func (a *state) heartAt(p *ui.Painter, r ui.Rect, t float64) {
	e := easeOut(clamp(t, 0, 1))
	alpha, grow, rise := 1.0, 1.0, 0.0
	if p.ReduceMotion() {
		alpha = 1 - e
	} else if e < 0.25 {
		alpha, grow = e/0.25, lerp(0.6, 1, e/0.25)
	} else {
		k := (e - 0.25) / 0.75
		alpha, rise = 1-k, -18*k
	}
	size := float32(16 * grow)
	p.Icon(heartSVG, ui.Rect{X: r.X + r.W/2 - size/2, Y: r.Y - 4 + float32(rise) + (16-size)/2, W: size, H: size}, a.heart.Alpha(float32(alpha)))
}
