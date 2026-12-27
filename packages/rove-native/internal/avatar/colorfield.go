package avatar

import (
	"math"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

func toHSV(c [3]uint8) (h, sat, v float64) {
	r, g, b := float64(c[0])/255, float64(c[1])/255, float64(c[2])/255
	hi, lo := max(r, g, b), min(r, g, b)
	v = hi
	d := hi - lo
	if hi > 0 {
		sat = d / hi
	}
	switch {
	case d == 0:
	case hi == r:
		h = math.Mod((g-b)/d+6, 6) * 60
	case hi == g:
		h = ((b-r)/d + 2) * 60
	default:
		h = ((r-g)/d + 4) * 60
	}
	return
}

func fromHSV(h, sat, v float64) [3]uint8 {
	f := func(n float64) uint8 {
		k := math.Mod(n+h/60, 6)
		return uint8(math.Round(255 * (v - v*sat*clamp(min(k, 4-k), 0, 1))))
	}
	return [3]uint8{f(5), f(3), f(1)}
}

func colorField(pal theme.Palette, color string, commit func(string)) {
	hue, sat, val := toHSV(parseHex(color))
	current := func() string {
		c := fromHSV(hue, sat, val)
		return hexOf(c)
	}
	drag := func(el ui.Element, set func(x, y float64)) {
		down := false
		el.OnPointer(func(ev ui.PointerEvent) {
			switch ev.Kind {
			case ui.PointerPress:
				down = true
			case ui.PointerMove:
			case ui.PointerRelease:
			default:
				down = false
				return
			}
			if !down {
				return
			}
			r := el.Bounds()
			set(clamp(float64(ev.X/r.W), 0, 1), clamp(float64(ev.Y/r.H), 0, 1))
			el.Repaint()
			if ev.Kind == ui.PointerRelease {
				down = false
				commit(current())
			}
		})
	}
	knob := func(p *ui.Painter, x, y float32) {
		p.Border(ui.Rect{X: x - 6, Y: y - 6, W: 12, H: 12}, s.Hex("#ffffff"), 2, 6)
		p.Border(ui.Rect{X: x - 7, Y: y - 7, W: 14, H: 14}, s.Hex("#000000").Alpha(0.35), 1, 7)
	}
	label := func() string { return i18n.T("avatar.customColor") }
	ui.Column().Style(s.Width(s.Fill), s.Shrink(0), s.Gap(6)).Children(func() {
		var area, bar ui.Element
		area = ui.Box().Style(s.Width(s.Fill), s.Height(72), s.Radius(6), s.Cursor(s.CursorPointer), s.BorderWidth(1), s.BorderColor(pal.Line)).Role(ui.RoleSlider).Label(label)
		bar = ui.Box().Style(s.Width(s.Fill), s.Height(14), s.Radius(7), s.Cursor(s.CursorPointer)).Role(ui.RoleSlider).Label(label)
		area.Draw(func(p *ui.Painter, r ui.Rect) {
			full := fromHSV(hue, 1, 1)
			end := s.RGB(full[0], full[1], full[2])
			p.FillGradient(r, ui.LinearGradient{Angle: 90, Stops: []ui.GradientStop{{Color: s.Hex("#ffffff"), At: 0}, {Color: end, At: 1}}}, 6)
			p.FillGradient(r, ui.LinearGradient{Angle: 180, Stops: []ui.GradientStop{{Color: s.RGBA(0, 0, 0, 0), At: 0}, {Color: s.Hex("#000000"), At: 1}}}, 6)
			knob(p, r.X+float32(sat)*r.W, r.Y+float32(1-val)*r.H)
		})
		bar.Draw(func(p *ui.Painter, r ui.Rect) {
			var stops []ui.GradientStop
			for i := range 7 {
				c := fromHSV(float64(i*60%360), 1, 1)
				stops = append(stops, ui.GradientStop{Color: s.RGB(c[0], c[1], c[2]), At: float32(i) / 6})
			}
			p.FillGradient(r, ui.LinearGradient{Angle: 90, Stops: stops}, 7)
			knob(p, r.X+float32(hue/360)*r.W, r.Y+r.H/2)
		})
		drag(area, func(x, y float64) { sat, val = x, 1-y })
		drag(bar, func(x, _ float64) {
			hue = x * 359.9
			area.Repaint()
		})
	})
}
