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

func TestTransitionMovesThenRests(t *testing.T) {
	x := ui.NewSignal(float32(1))
	var reduce bool
	tester := ui.NewTester(func() {
		ctx = ui.Current()
		ui.Box().Style(s.Width(40), s.Height(40), s.Background(s.RGB(255, 255, 255))).Children(func() {
			ui.Box().Style(s.Dynamic(func() s.Attr {
				a := append(transition([]any{"opacity", "200ms", "linear", "0s"}),
					s.Width(40), s.Height(40), s.Background(s.RGB(0, 0, 0)), s.Opacity(x.Get()))
				return s.Of(a...)
			}))
		})
	}, 40, 40)
	defer tester.Close()
	shade := func() uint8 { return tester.Image().RGBAAt(tester.Image().Rect.Dx()/2, tester.Image().Rect.Dy()/2).R }
	tester.Frame()
	if reduce = ctx.Preferences().ReduceMotion; reduce {
		t.Skip("the tester asks for less motion")
	}
	before := shade()
	x.Set(0)
	tester.Advance(100 * time.Millisecond)
	half := shade()
	tester.Advance(300 * time.Millisecond)
	if after := shade(); !(before < half && half < after) || after != 255 {
		t.Fatal(before, half, after)
	}
}
