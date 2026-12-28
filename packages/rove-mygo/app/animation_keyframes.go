package main

import (
	"maps"
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type track [][2]float64

type keyframed struct {
	id                     string
	start                  time.Time
	duration, delay, count float64
	ease, over             ui.Easing
	direction, fill        string
	tracks                 map[string]track
}

type player struct {
	opacity *ui.Signal[float32]
	pose    *ui.Signal[s.Transform]
	on      ui.Element
	list    []keyframed
}

var (
	players = map[int]*player{}
	playing = map[int]bool{}
	ticker  *ui.FrameLoop
)

func parseKeyframed(v any, now time.Time) keyframed {
	m := v.(map[string]any)
	str := func(k string) string { x, _ := m[k].(string); return x }
	num := func(k string) float64 { x, _ := m[k].(float64); return x }
	a := keyframed{
		id: str("id"), start: now.Add(-time.Duration(num("at") * float64(time.Millisecond))),
		duration: num("duration"), delay: num("delay"), count: num("count"),
		ease: cssEasing(str("easing")), direction: str("direction"), fill: str("fill"),
		tracks: map[string]track{},
	}
	if x := str("over"); x != "" {
		a.over = cssEasing(x)
	}
	tracks, _ := m["f"].(map[string]any)
	for name, points := range tracks {
		var t track
		for _, p := range points.([]any) {
			q := p.([]any)
			t = append(t, [2]float64{q[0].(float64), q[1].(float64)})
		}
		a.tracks[name] = t
	}
	return a
}

func (a *keyframed) progress(now time.Time) (p float64, shows, more bool) {
	if a.count < 0 {
		return 0, false, false
	}
	t := float64(now.Sub(a.start))/float64(time.Millisecond) - a.delay
	switch {
	case t < 0:
		return a.turned(0, 0), a.fill == "backwards" || a.fill == "both", true
	case a.duration <= 0 || t >= a.duration*a.count:
		last := math.Ceil(a.count) - 1
		end := a.count - last
		return a.turned(max(last, 0), end), a.fill == "forwards" || a.fill == "both", false
	}
	n, at := math.Modf(t / a.duration)
	return a.turned(n, at), true, true
}

func (a *keyframed) turned(iteration, at float64) float64 {
	odd := int(iteration)%2 == 1
	if a.direction == "reverse" || a.direction == "alternate" && odd || a.direction == "alternate-reverse" && !odd {
		return 1 - at
	}
	return at
}

const loopSteps = 32

func (a *keyframed) looped(rest float64) *loop {
	o := a.tracks["o"]
	if a.count >= 0 || a.duration <= 0 || o == nil || len(a.tracks) != 1 {
		return nil
	}
	lp := &loop{
		turn:  time.Duration(a.duration * float64(time.Millisecond)),
		start: a.start.Add(time.Duration(a.delay * float64(time.Millisecond))),
		css:   true,
	}
	for i := range loopSteps {
		p := float64(i) / loopSteps
		lp.at = append(lp.at, float32(p))
		lp.vals = append(lp.vals, float32(o.at(a.turned(0, p), a.ease, rest)))
	}
	return lp
}

func (n *node) bar() bool {
	if !n.on || !n.el.Valid() || n.kids == nil || len(n.kids.Peek()) > 0 || n.raw["r"] == nil {
		return false
	}
	r := n.el.Bounds()
	return r.W > 0 && r.H > 0 && r.H <= 24
}

func (n *node) corner(r ui.Rect) float32 {
	c, ok := n.raw["r"].([]any)
	if !ok || len(c) == 0 {
		return r.H / 2
	}
	return min(f(c[0]), r.H/2, r.W/2)
}

func (n *node) systemLoop(list []keyframed) {
	rest, ok := n.own()["o"]
	if !ok {
		rest = 1
	}
	var lp *loop
	if !still {
		for i := range list {
			if x := list[i].looped(rest); x != nil {
				lp = x
			}
		}
	}
	old := loops[n.id]
	if lp == nil {
		if old != nil && old.css {
			delete(loops, n.id)
			n.land()
			n.op.Set(-1)
		}
		return
	}
	if old != nil && old.css && old.start.Equal(lp.start) {
		return
	}
	n.land()
	n.op.Set(-1)
	loops[n.id] = lp
	later = append(later, func() {
		if loops[n.id] == lp && nodes[n.id] == n && floats[n.id] == nil {
			n.play(lp)
		}
	})
}

func (t track) at(p float64, ease ui.Easing, rest float64) float64 {
	from := [2]float64{0, rest}
	for _, to := range t {
		if to[0] >= p && to[0] > from[0] {
			k := float64(ease(float32((p - from[0]) / (to[0] - from[0]))))
			return from[1] + (to[1]-from[1])*k
		}
		from = to
	}
	if from[0] >= 1 {
		return from[1]
	}
	k := float64(ease(float32((p - from[0]) / (1 - from[0]))))
	return from[1] + (rest-from[1])*k
}

func shown(list []keyframed, now time.Time, reduce bool, own map[string]float64) (opacity float32, pose s.Transform, more bool) {
	rest := map[string]float64{"o": 1, "x": 0, "y": 0, "xp": 0, "yp": 0, "sc": 1, "sx": 1, "sy": 1, "rot": 0}
	for k, x := range own {
		rest[k] = x
	}
	v := maps.Clone(rest)
	for i := range list {
		a := &list[i]
		p, shows, going := a.progress(now)
		if reduce {
			p, shows, going = a.turned(math.Ceil(a.count)-1, 1), a.count >= 0 && (a.fill == "forwards" || a.fill == "both"), false
		}
		more = more || going
		if !shows {
			continue
		}
		if a.over != nil {
			p = float64(a.over(float32(p)))
		}
		for name, t := range a.tracks {
			v[name] = t.at(p, a.ease, rest[name])
		}
	}
	by := func(k string) float32 { return float32(v[k] - rest[k]) }
	times := func(k string) float64 {
		if rest[k] == 0 {
			return 1
		}
		return v[k] / rest[k]
	}
	scale := func(k string) float32 { return float32(max(times("sc")*times(k), 1e-4)) }
	pose = s.Transform{X: by("x"), Y: by("y"), XPercent: by("xp"), YPercent: by("yp"), ScaleX: scale("sx"), ScaleY: scale("sy"), Rotate: by("rot")}
	return float32(times("o")), pose, more
}

func (n *node) own() map[string]float64 {
	own := map[string]float64{}
	number := func(from, to string) {
		if x, ok := n.raw[from].(float64); ok {
			own[to] = x
		}
	}
	number("op", "o")
	number("sc", "sc")
	number("sy", "sy")
	number("rot", "rot")
	if t, ok := n.raw["tr"].([]any); ok && len(t) == 4 {
		for i, k := range []string{"x", "y", "xp", "yp"} {
			own[k], _ = t[i].(float64)
		}
	}
	if n.op != nil {
		if x := n.op.Peek(); x >= 0 {
			own["o"] = float64(x)
		}
	}
	return own
}

func (n *node) animate(list []any) {
	p := players[n.id]
	if p == nil {
		if len(list) == 0 {
			return
		}
		p = &player{opacity: ui.NewSignal[float32](1), pose: ui.NewSignal(s.Transform{})}
		players[n.id] = p
	}
	now := time.Now()
	old := p.list
	p.list = nil
	for _, v := range list {
		a := parseKeyframed(v, now)
		for _, o := range old {
			if o.id == a.id {
				a.start = o.start
			}
		}
		p.list = append(p.list, a)
	}
	n.systemLoop(p.list)
	p.attach(n)
}

func (p *player) attach(n *node) {
	if !n.on || !n.el.Valid() {
		later = append(later, func() {
			if players[n.id] == p && nodes[n.id] == n && n.on {
				p.attach(n)
			}
		})
		return
	}
	if p.on != n.el {
		p.on = n.el
		n.el.Style(ui.LiveOpacity(p.opacity), ui.LivePose(p.pose))
	}
	playing[n.id] = true
	if ticker == nil {
		ticker = ui.OnFrame(func(ui.Frame) bool { return tick(time.Now()) })
	}
	tick(time.Now())
	ticker.Start()
}

func tick(now time.Time) bool {
	for id := range playing {
		p := players[id]
		if p == nil {
			delete(playing, id)
			continue
		}
		opacity, pose, more := shown(p.list, now, still, nodeOwn(id))
		p.opacity.Set(opacity)
		p.pose.Set(pose)
		if !more {
			delete(playing, id)
		}
	}
	return len(playing) > 0
}

var still, systemStill, stillRead bool

func relook() {
	for id, p := range players {
		if n := nodes[id]; n != nil {
			n.systemLoop(p.list)
		}
	}
}

func motionFrame() {
	system := ctx.Preferences().ReduceMotion
	if stillRead && system == systemStill {
		return
	}
	was, first := still, !stillRead
	stillRead, systemStill, still = true, system, reduceMotion()
	if !first && still != was {
		relook()
		send(map[string]any{"t": "motion", "reduce": still})
	}
}

func nodeOwn(id int) map[string]float64 {
	if n := nodes[id]; n != nil {
		return n.own()
	}
	return nil
}

func dropPlayer(id int) {
	delete(players, id)
	delete(playing, id)
}
