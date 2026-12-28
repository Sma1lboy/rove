package main

import (
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

func TestKeyframesFollowDelayFillAndCount(t *testing.T) {
	now := time.Now()
	after := func(ms int) time.Time { return now.Add(time.Duration(ms) * time.Millisecond) }
	a := keyframed{start: now, duration: 100, delay: 50, count: 1, ease: ui.Linear, direction: "normal", fill: "none",
		tracks: map[string]track{"o": {{0, 0}}, "y": {{1, 8}}}}
	at := func(ms int) (float32, float32, bool) {
		o, pose, more := shown([]keyframed{a}, after(ms), false, nil)
		return o, pose.Y, more
	}
	for _, c := range []struct {
		ms   int
		o, y float32
		more bool
	}{{0, 1, 0, true}, {100, 0.5, 4, true}, {200, 1, 0, false}} {
		if o, y, more := at(c.ms); o != c.o || y != c.y || more != c.more {
			t.Fatal(c, o, y, more)
		}
	}
	a.fill = "both"
	if o, _, _ := at(0); o != 0 {
		t.Fatal("backwards", o)
	}
	if _, y, _ := at(200); y != 8 {
		t.Fatal("forwards", y)
	}
	a.count, a.direction = -1, "normal"
	if o, _, more := at(100); o != 1 || more {
		t.Fatal("a loop is left to the system layers", o, more)
	}
}

func TestKeyframedNodePaintsThenRests(t *testing.T) {
	players, playing, ticker = map[int]*player{}, map[int]bool{}, nil
	start := ui.NewSignal(false)
	var n *node
	tester := ui.NewTester(func() {
		ctx = ui.Current()
		ui.Box().Style(s.Width(40), s.Height(40), s.Background(s.RGB(255, 255, 255))).Children(func() {
			el := ui.Box().Style(s.Width(40), s.Height(40), s.Background(s.RGB(0, 0, 0)))
			n = &node{id: 1, on: true, el: el}
		})
		ui.Effect(func() {
			if start.Get() {
				n.animate([]any{map[string]any{"id": "a", "duration": 10_000.0, "count": 1.0, "easing": "linear", "fill": "forwards",
					"f": map[string]any{"o": []any{[]any{1.0, 0.0}}}}})
			}
		})
	}, 40, 40)
	defer tester.Close()
	tester.SetPreferences(ui.Preferences{})
	shade := func() uint8 { return tester.Image().RGBAAt(5, 5).R }
	start.Set(true)
	tester.Frame()
	p := players[1]
	p.list[0].start = time.Now().Add(-5 * time.Second)
	tester.Frame()
	half := shade()
	p.list[0].start = time.Now().Add(-11 * time.Second)
	tester.Frame()
	if done := shade(); half < 90 || half > 170 || done != 255 || len(playing) != 0 {
		t.Fatal(half, done, playing)
	}
	n.animate(nil)
	tester.Frame()
	tester.Frame()
	if ticker.Running() || shade() != 0 {
		t.Fatal("still moving, or not the element's own", ticker.Running(), shade())
	}
	n.el.Style(s.Opacity(0.5))
	tester.Frame()
	if own := shade(); own < 90 || own > 170 {
		t.Fatal("the element's own opacity is lost", own)
	}
}

func TestAnOpacityLoopIsSampledForTheSystem(t *testing.T) {
	a := keyframed{start: time.Now(), duration: 1600, delay: 200, count: -1, ease: ui.Linear, direction: "normal",
		tracks: map[string]track{"o": {{0.5, 0.3}}}}
	lp := a.looped(1)
	if lp == nil || lp.turn != 1600*time.Millisecond || lp.vals[0] != 1 || lp.vals[loopSteps/2] != 0.3 || lp.start != a.start.Add(200*time.Millisecond) {
		t.Fatalf("%+v", lp)
	}
	a.tracks["y"] = track{{1, 2}}
	if a.looped(1) != nil {
		t.Fatal("only an opacity loop can be a system layer")
	}
}

func TestKeyframesReplaceTheElementsOwnValuesAndHandThemBack(t *testing.T) {
	now := time.Now()
	a := keyframed{start: now, duration: 100, count: 1, ease: ui.Linear, direction: "normal", fill: "none",
		tracks: map[string]track{"o": {{0.5, 1}}, "y": {{0.5, 6}}, "sc": {{0.5, 1}}}}
	own := map[string]float64{"o": 0.5, "y": -10, "sc": 2}
	at := func(ms int) (float32, float32, float32) {
		o, pose, _ := shown([]keyframed{a}, now.Add(time.Duration(ms)*time.Millisecond), false, own)
		return 0.5 * o, -10 + pose.Y, 2 * pose.ScaleX
	}
	for _, c := range []struct {
		ms          int
		o, y, scale float32
	}{{0, 0.5, -10, 2}, {50, 1, 6, 1}, {100, 0.5, -10, 2}} {
		if o, y, scale := at(c.ms); o != c.o || y != c.y || scale != c.scale {
			t.Fatal(c, o, y, scale)
		}
	}
}

func TestLoopsStopAndStartAsTheSystemSettingChanges(t *testing.T) {
	players, loops, nodes = map[int]*player{}, map[int]*loop{}, map[int]*node{}
	var n *node
	tester := ui.NewTester(func() {
		ctx = ui.Current()
		n = &node{id: 1, op: ui.NewSignal[float32](-1)}
	}, 40, 40)
	defer tester.Close()
	nodes[1] = n
	players[1] = &player{list: []keyframed{{start: time.Now(), duration: 1000, count: -1, ease: ui.Linear, direction: "normal",
		tracks: map[string]track{"o": {{0.5, 0.3}}}}}}
	for _, reduce := range []bool{false, true, false} {
		tester.SetPreferences(ui.Preferences{ReduceMotion: reduce})
		tester.Frame()
		relook()
		if running := loops[1] != nil; running == reduce {
			t.Fatal("reduce", reduce, "loop runs", running)
		}
	}
}
