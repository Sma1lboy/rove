package main

import (
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

var transitions = map[[4]string]*s.Attr{}

func transition(v []any) []s.Attr {
	var key [4]string
	for i := range key {
		key[i], _ = v[i].(string)
	}
	a, ok := transitions[key]
	if !ok {
		if t := parseTransition(v); t != nil {
			x := s.Of(ui.Animate(t), s.When(func() bool { return still }, ui.Animate(nil)))
			a = &x
		}
		transitions[key] = a
	}
	if a == nil {
		return nil
	}
	return []s.Attr{*a}
}

func parseTransition(v []any) *ui.Transition {
	var lists [4][]string
	for i := range lists {
		x, _ := v[i].(string)
		lists[i] = cssList(x)
	}
	nth := func(i, n int) string {
		if l := lists[i]; len(l) > 0 {
			return l[n%len(l)]
		}
		return ""
	}
	t := &ui.Transition{}
	found := false
	for i, p := range lists[0] {
		d := cssTime(nth(1, i))
		if d <= 0 {
			continue
		}
		switch p {
		case "all":
			t.Colors, t.Opacity, t.Radius, t.Shadow, t.Pose, t.Width, t.Height = true, true, true, true, true, true, true
		case "color", "background-color", "border-color", "fill", "stroke":
			t.Colors = true
		case "opacity":
			t.Opacity = true
		case "border-radius":
			t.Radius = true
		case "box-shadow":
			t.Shadow = true
		case "transform", "translate", "scale", "rotate":
			t.Pose = true
		case "width":
			t.Width = true
		case "height":
			t.Height = true
		case "left", "top", "right", "bottom", "inset-inline-start":
			t.Position = true
		default:
			continue
		}
		if !found {
			t.Animation = ui.Animation{Duration: d, Ease: cssEasing(nth(2, i)), Delay: max(cssTime(nth(3, i)), 0)}
			found = true
		}
	}
	if !found {
		return nil
	}
	return t
}

func cssList(v string) []string {
	var out []string
	depth, from := 0, 0
	for i, c := range v {
		switch c {
		case '(':
			depth++
		case ')':
			depth--
		case ',':
			if depth == 0 {
				out, from = append(out, strings.TrimSpace(v[from:i])), i+1
			}
		}
	}
	if last := strings.TrimSpace(v[from:]); last != "" {
		out = append(out, last)
	}
	return out
}

func cssTime(v string) time.Duration {
	unit := time.Second
	if n, ok := strings.CutSuffix(v, "ms"); ok {
		v, unit = n, time.Millisecond
	} else if n, ok := strings.CutSuffix(v, "s"); ok {
		v = n
	}
	n, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil {
		return 0
	}
	return time.Duration(n * float64(unit))
}

func cssEasing(v string) ui.Easing {
	switch v {
	case "linear":
		return ui.Linear
	case "ease-in":
		return ui.CubicBezier(0.42, 0, 1, 1)
	case "ease-out":
		return ui.CubicBezier(0, 0, 0.58, 1)
	case "ease-in-out":
		return ui.CubicBezier(0.42, 0, 0.58, 1)
	}
	if args, ok := strings.CutPrefix(v, "cubic-bezier("); ok {
		var p [4]float32
		l := cssList(strings.TrimSuffix(args, ")"))
		if len(l) == 4 {
			bad := false
			for i := range p {
				n, err := strconv.ParseFloat(l[i], 32)
				p[i], bad = float32(n), bad || err != nil
			}
			if !bad && p[0] >= 0 && p[0] <= 1 && p[2] >= 0 && p[2] <= 1 {
				return ui.CubicBezier(p[0], p[1], p[2], p[3])
			}
		}
	}
	return ui.CubicBezier(0.25, 0.1, 0.25, 1)
}
