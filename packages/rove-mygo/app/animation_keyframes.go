package main

import (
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
	ease                   ui.Easing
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

func shown(list []keyframed, now time.Time, reduce bool) (opacity float32, pose s.Transform, more bool) {
	v := map[string]float64{"o": 1, "x": 0, "y": 0, "xp": 0, "yp": 0, "sc": 1, "sx": 1, "sy": 1, "rot": 0}
	rest := map[string]float64{"o": 1, "sc": 1, "sx": 1, "sy": 1}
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
		for name, t := range a.tracks {
			v[name] = t.at(p, a.ease, rest[name])
		}
	}
	n := func(k string) float32 { return float32(v[k]) }
	scale := func(k string) float32 { return float32(max(v["sc"]*v[k], 1e-4)) }
	pose = s.Transform{X: n("x"), Y: n("y"), XPercent: n("xp"), YPercent: n("yp"), ScaleX: scale("sx"), ScaleY: scale("sy"), Rotate: n("rot")}
	return n("o"), pose, more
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
	reduce := ctx.Preferences().ReduceMotion
	for id := range playing {
		p := players[id]
		if p == nil {
			delete(playing, id)
			continue
		}
		opacity, pose, more := shown(p.list, now, reduce)
		p.opacity.Set(opacity)
		p.pose.Set(pose)
		if !more {
			delete(playing, id)
		}
	}
	return len(playing) > 0
}

var toldReduce bool

func motionFrame() {
	if reduce := ctx.Preferences().ReduceMotion; reduce != toldReduce {
		toldReduce = reduce
		send(map[string]any{"t": "motion", "reduce": reduce})
	}
}

func dropPlayer(id int) {
	delete(players, id)
	delete(playing, id)
}
