package main

import (
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

func TestParseTransition(t *testing.T) {
	got := parseTransition([]any{"color, background-color, scale", "120ms", "cubic-bezier(0.2, 0, 0, 1)", "0s"})
	if got == nil || !got.Colors || !got.Pose || got.Opacity || got.Animation.Duration != 120*time.Millisecond {
		t.Fatalf("%+v", got)
	}
	for _, none := range [][]any{{"none", "120ms", "ease", ""}, {"opacity", "0s", "ease", ""}, {"filter", "1s", "ease", ""}, {nil, nil, nil, nil}} {
		if parseTransition(none) != nil {
			t.Fatal(none)
		}
	}
}

func fading(t *testing.T) (*ui.Tester, *ui.Signal[float32], *ui.Signal[bool], func() uint8) {
	x, shown := ui.NewSignal(float32(1)), ui.NewSignal(true)
	tester := ui.NewTester(func() {
		ctx = ui.Current()
		ui.Box().Style(s.Width(40), s.Height(40), s.Background(s.RGB(255, 255, 255))).Children(func() {
			ui.Show(shown.Get, func() {
				ui.Box().Style(s.Dynamic(func() s.Attr {
					a := append(transition([]any{"opacity", "200ms", "linear", "0s"}),
						s.Width(40), s.Height(40), s.Background(s.RGB(0, 0, 0)), s.Opacity(x.Get()))
					return s.Of(a...)
				}))
			})
		})
	}, 40, 40)
	t.Cleanup(tester.Close)
	shade := func() uint8 {
		img := tester.Image()
		return img.RGBAAt(img.Rect.Dx()/2, img.Rect.Dy()/2).R
	}
	return tester, x, shown, shade
}

func TestTransitionMovesThenRests(t *testing.T) {
	tester, x, _, shade := fading(t)
	tester.SetPreferences(ui.Preferences{})
	tester.Frame()
	before := shade()
	x.Set(0)
	tester.Advance(100 * time.Millisecond)
	half := shade()
	tester.Advance(300 * time.Millisecond)
	if after := shade(); !(before < half && half < after) || after != 255 {
		t.Fatal(before, half, after)
	}
}

func TestTransitionTurnsBackFromWhereItIs(t *testing.T) {
	tester, x, _, shade := fading(t)
	tester.SetPreferences(ui.Preferences{})
	tester.Frame()
	x.Set(0)
	tester.Advance(100 * time.Millisecond)
	half := shade()
	x.Set(1)
	tester.Frame()
	turned := shade()
	tester.Advance(100 * time.Millisecond)
	back := shade()
	tester.Advance(300 * time.Millisecond)
	if d := int(turned) - int(half); d < -30 || d > 30 || !(back < turned) || shade() != 0 {
		t.Fatal(half, turned, back, shade())
	}
}

func TestNoTransitionOnAppearing(t *testing.T) {
	tester, x, shown, shade := fading(t)
	tester.SetPreferences(ui.Preferences{})
	shown.Set(false)
	tester.Frame()
	x.Set(0.5)
	shown.Set(true)
	tester.Frame()
	first := shade()
	tester.Advance(300 * time.Millisecond)
	if first != shade() || first == 0 || first == 255 {
		t.Fatal(first, shade())
	}
}

func TestNoTransitionWithReducedMotion(t *testing.T) {
	tester, x, _, shade := fading(t)
	still = true
	defer func() { still = false }()
	tester.Frame()
	x.Set(0)
	tester.Frame()
	if shade() != 255 {
		t.Fatal(shade())
	}
}

func TestTransitionTakesTheTimingOfTheFirstPropertyThatMoves(t *testing.T) {
	got := parseTransition([]any{"filter, visibility, opacity, translate", "900ms, 0ms, 150ms, 300ms", "linear, linear, linear, linear", "0ms, 150ms, 20ms, 0ms"})
	if got == nil || got.Animation.Duration != 150*time.Millisecond || got.Animation.Delay != 20*time.Millisecond || !got.Opacity || !got.Pose || got.Colors {
		t.Fatalf("%+v", got)
	}
}
