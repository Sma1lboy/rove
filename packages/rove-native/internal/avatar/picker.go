package avatar

import (
	"fmt"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

func ShapeLabel(id string) string {
	return i18n.T("avatar.shape." + id)
}

func FreeLook(worn []Look) Look {
	shapes := map[string]int{}
	colors := map[string]int{}
	for _, l := range worn {
		if validPart(l.Shape) && shapeProfiles[l.Shape] != nil {
			shapes[l.Shape]++
		}
		if validHex(l.Color) {
			colors[normalizeHex(l.Color)]++
		}
	}
	bestShape := shapeIDs[0]
	for _, id := range shapeIDs {
		if shapes[id] < shapes[bestShape] {
			bestShape = id
		}
	}
	bestColor := bodyColors[0]
	for _, c := range bodyColors {
		if colors[c] < colors[bestColor] {
			bestColor = c
		}
	}
	return Look{Shape: bestShape, Color: bestColor}
}

type pickerState struct {
	scroll *ui.ScrollState
	custom *ui.Signal[bool]
}

var pickers = map[string]*pickerState{}

func pickerFor(repo string) *pickerState {
	if len(pickers) > 64 {
		clear(pickers)
	}
	st := pickers[repo]
	if st == nil {
		st = &pickerState{ui.NewScrollState(), ui.NewSignal(false)}
		pickers[repo] = st
	}
	return st
}

func swatchBorder(pal theme.Palette, on bool) s.Color {
	if on {
		return pal.LineActive
	}
	return pal.Line
}

func LookPicker(pal theme.Palette, repo string, look Look, onChange func(Look), scales ...theme.TypeScale) ui.Element {
	sz := theme.Type(func() float64 { return 14 })
	if len(scales) > 0 {
		sz = scales[0]
	}
	res := resolve(repo, look)
	shapeID, color := res.shape.id, hexOf(res.ink)
	st := pickerFor(repo)
	go prewarm()
	wrap := ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1), s.MaxHeight(208))
	wrap.Children(func() {
		ui.ScrollView().TrackScroll(st.scroll).Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1), s.Gap(8), s.Padding(2)).Children(func() {
			head := func(key string) {
				ui.Text(func() string { return i18n.T(key) }).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight),
					s.TextColor(pal.Muted),
				)
			}
			head("avatar.lookShape")
			ui.Box().Style(s.Width(s.Fill), s.Shrink(0), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(42))), s.Gap(8)).Children(func() {
				for _, id := range shapeIDs {
					shapePart(pal, repo, id, color, !res.character && shapeID == id, onChange)
				}
			})
			head("avatar.lookColor")
			custom := !res.character && !containsID(bodyColors, color)
			ui.Row().Style(s.Width(s.Fill), s.Shrink(0), s.Gap(4), s.Wrap(true), s.Align(s.Center), s.PaddingY(2)).Children(func() {
				for _, hex := range bodyColors {
					on := !res.character && color == hex
					swatch("avatar-color-"+hex, hex, pal, on, func() { onChange(Look{Shape: shapeID, Color: hex}) }).
						Style(s.Background(s.Hex(hex)))
				}
				open := swatch("avatar-color-custom", i18n.T("avatar.customColor"), pal, custom, func() { st.custom.Set(!st.custom.Peek()) })
				if custom {
					open.Style(s.Background(s.Hex(color)))
				} else {
					open.Draw(conicSwatch)
				}
			})
			ui.DynamicOn(func() bool { return st.custom.Get() }, func(on bool) {
				if on {
					colorField(pal, color, func(hex string) { onChange(Look{Shape: shapeID, Color: hex}) })
				}
			})
		})
	})
	wrap.DrawOver(func(p *ui.Painter, r ui.Rect) { fades(p, r, pal.Sidebar, st.scroll) })
	return wrap
}

func fades(p *ui.Painter, r ui.Rect, bg s.Color, st *ui.ScrollState) {
	const eps = 2
	y, maxY := st.Y(), st.MaxY()
	edge := func(rect ui.Rect, angle float32) {
		p.FillGradient(rect, ui.LinearGradient{Angle: angle, Stops: []ui.GradientStop{{Color: bg, At: 0}, {Color: bg.Alpha(0), At: 1}}}, 0)
	}
	if y > eps {
		edge(ui.Rect{X: r.X, Y: r.Y, W: r.W, H: 20}, 180)
	}
	if y < maxY-eps {
		edge(ui.Rect{X: r.X, Y: r.Y + r.H - 32, W: r.W, H: 32}, 0)
		p.Fill(ui.Rect{X: r.X, Y: r.Y + r.H - 1, W: r.W, H: 1}, p.Theme().Border, 0)
	}
}

func shapePart(pal theme.Palette, repo, id, color string, on bool, onChange func(Look)) {
	label := func() string { return i18n.T("avatar.shape." + id) }
	width := float32(1)
	if on {
		width = 2
	}
	ui.Box().Style(
		s.AspectRatio(1), s.Radius(8), s.Padding(2), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.Background(pal.Surface),
		s.BorderWidth(width), s.BorderColor(swatchBorder(pal, on)),
		s.Hover(s.Background(pal.Hover)), s.Pressed(s.Scale(0.95)),
	).Key("avatar-shape-" + id).Role(ui.RoleButton).Label(label).Tooltip(label).Focusable().
		OnClick(func() { onChange(Look{Shape: id, Color: color}) }).
		Children(func() {
			View(Props{Repo: repo, Look: Look{Shape: id, Color: color}, Size: 34, Still: true, Ring: pal.Surface, Muted: pal.Muted})
		})
}

func swatch(key, label string, pal theme.Palette, on bool, click func()) ui.Element {
	width := float32(1)
	if on {
		width = 2
	}
	name := func() string { return label }
	return ui.Box().Style(
		s.Width(24), s.Height(24), s.Shrink(0), s.Radius(999), s.Cursor(s.CursorPointer),
		s.BorderWidth(width), s.BorderColor(swatchBorder(pal, on)), s.Pressed(s.Scale(0.92)),
	).Key(key).Role(ui.RoleButton).Label(name).Tooltip(name).Focusable().OnClick(click)
}

func conicSwatch(p *ui.Painter, r ui.Rect) {
	stops := []string{"#ff4466", "#ffcc55", "#66cc88", "#55ccff", "#9966ff", "#ff4466"}
	g := ui.ConicGradient{}
	for i, hex := range stops {
		g.Stops = append(g.Stops, ui.GradientStop{Color: s.Hex(hex), At: float32(i) / float32(len(stops)-1)})
	}
	p.FillConicGradient(r, g, r.W/2)
}

var prewarmed sync.Once

func prewarm() {
	prewarmed.Do(func() {
		for _, id := range shapeIDs {
			asset("shape-" + id)
		}
	})
}

func hexOf(c [3]uint8) string {
	return fmt.Sprintf("#%02x%02x%02x", c[0], c[1], c[2])
}
