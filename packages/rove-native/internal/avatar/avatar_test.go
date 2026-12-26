package avatar

import (
	"image"
	"testing"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
)

func TestShapesAndExpressionsComplete(t *testing.T) {
	if len(shapeProfiles) != len(shapeIDs) {
		t.Fatalf("shapes = %d, want %d", len(shapeProfiles), len(shapeIDs))
	}
	for _, id := range shapeIDs {
		shape := shapeProfiles[id]
		if shape == nil || len(shape.radii) != profileSamples {
			t.Fatalf("shape %q incomplete", id)
		}
		peak := 0.0
		for _, r := range shape.radii {
			if r > peak {
				peak = r
			}
		}
		if peak <= 0.5 || peak > 1.5 {
			t.Errorf("shape %q peak radius = %v", id, peak)
		}
		if shape.fit.scale <= 0 {
			t.Errorf("shape %q has no fit scale", id)
		}
	}
	for _, id := range faceIDs {
		face, ok := expressions[id]
		if !ok {
			t.Fatalf("expression %q missing", id)
		}
		for i, e := range face.eyes {
			if e.w <= 0 || e.h <= 0 || e.open <= 0 {
				t.Errorf("expression %q eye %d = %+v", id, i, e)
			}
		}
		if face.split <= 0 {
			t.Errorf("expression %q split = %v", id, face.split)
		}
	}
}

func TestResolveUsesLookAndRepo(t *testing.T) {
	res := resolve("/r/bots/Scout", Look{Shape: "cloud", Color: "#8B5CF6", Face: "happy"})
	if res.shape.id != "cloud" || res.face.id != "happy" {
		t.Fatalf("resolved = %s %s", res.shape.id, res.face.id)
	}
	if got := hexOf(res.ink); got != "#8b5cf6" {
		t.Fatalf("ink = %s", got)
	}
	again := resolve("/r/bots/Scout", Look{})
	if again.shape.id != resolve("/r/bots/Scout", Look{}).shape.id || again.face.id != resolve("/r/bots/Scout", Look{}).face.id {
		t.Fatal("resolve must be deterministic")
	}
	other := resolve("/r/bots/Other", Look{})
	if other.shape.id == again.shape.id && other.face.id == again.face.id && hexOf(other.ink) == hexOf(again.ink) {
		t.Fatal("different bots should differ somewhere")
	}
	rove := resolve("/r/bots/rove", Look{})
	if rove.shape.id != "squircle" || hexOf(rove.ink) != "#e45206" {
		t.Fatalf("rove = %s %s", rove.shape.id, hexOf(rove.ink))
	}
	char := resolve("/r/bots/x", Look{Character: "cloe"})
	if char.shape.id != "triangle" || hexOf(char.ink) != "#df2986" {
		t.Fatalf("cloe = %s %s", char.shape.id, hexOf(char.ink))
	}
}

func countOpaque(img *image.RGBA, w, h int) int {
	n := 0
	for y := range h {
		for x := range w {
			if img.RGBAAt(x, y).A > 0 {
				n++
			}
		}
	}
	return n
}

func TestViewRendersEveryPose(t *testing.T) {
	poses := []Pose{Idle, Working, Waiting, Done, Failed, Asleep}
	rendered := map[Pose][]byte{}
	for _, pose := range poses {
		p := pose
		tt := ui.NewTester(func() {
			ui.Box().Style(s.Width(64), s.Height(64)).Children(func() {
				View(Props{Repo: "/r/bots/Scout", Look: Look{Shape: "cloud", Color: "#3b93f0"}, Pose: p, Size: 64, Still: true, Ring: s.Hex("#141413")})
			})
		}, 64, 64)
		img := tt.Image()
		if n := countOpaque(img, 64, 64); n < 400 {
			t.Fatalf("pose %d drew only %d pixels", pose, n)
		}
		rendered[pose] = append([]byte(nil), img.Pix...)
	}
	if string(rendered[Idle]) == string(rendered[Done]) {
		t.Fatal("done should draw its notification dot")
	}
	if string(rendered[Idle]) == string(rendered[Working]) {
		t.Fatal("working should differ from idle")
	}
}

func TestReducedMotionAndStillAgree(t *testing.T) {
	view := func() {
		ui.Box().Style(s.Width(48), s.Height(48)).Children(func() {
			View(Props{Repo: "/r/bots/Scout", Pose: Working, Size: 48, Still: true})
		})
	}
	still := ui.NewTester(view, 48, 48)
	motion := ui.NewTesterWith(view, 48, 48, ui.TesterOptions{ReduceMotion: true})
	if string(still.Image().Pix) != string(motion.Image().Pix) {
		t.Fatal("reduced motion should render the settled frame")
	}
}

func TestLookPickerBuilds(t *testing.T) {
	pal := theme.DefaultPalettes().Dark
	changed := 0
	tt := ui.NewTester(func() {
		LookPicker(pal, "Scout", Look{Shape: "circle", Color: "#f08a24"}, func(Look) { changed++ })
	}, 520, 320)
	if n := countOpaque(tt.Image(), 520, 320); n < 1000 {
		t.Fatalf("picker drew %d pixels", n)
	}
}
