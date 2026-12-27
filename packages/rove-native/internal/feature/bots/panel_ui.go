package bots

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func pnSVG(body string) *ui.SVG {
	svg, err := ui.ParseSVG([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` + body + `</svg>`))
	if err != nil {
		panic(err)
	}
	return svg
}

var (
	pnSparkles = pnSVG(`<path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z"/>`)
	pnCPU      = pnSVG(`<path d="M5 6a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z"/><path d="M9 9h6v6h-6z"/><path d="M3 10h2M3 14h2M10 3v2M14 3v2M21 10h-2M21 14h-2M14 21v-2M10 21v-2"/>`)
	pnFeather  = pnSVG(`<path d="M4 20l10 -10m0 -5v5h5m-9 -1v5h5m-9 -1v5h5m-5 -5l4 -4l4 -4a2.828 2.828 0 1 1 4 4l-4 4l-4 4"/>`)
	pnHeart    = pnSVG(`<path fill="currentColor" stroke="none" d="M6.979 3.074a6 6 0 0 1 4.988 1.425l.037 .033l.034 -.03a6 6 0 0 1 4.733 -1.44l.246 .036a6 6 0 0 1 3.364 10.008l-.18 .185l-.048 .041l-7.45 7.379a1 1 0 0 1 -1.313 .082l-.094 -.082l-7.493 -7.422a6 6 0 0 1 3.176 -10.215z"/>`)
)

func pnColor(app *state.App, pick func(theme.Palette) s.Color) func() s.Color {
	return func() s.Color { return pick(app.Palette.Get()) }
}

func pnInk(p theme.Palette) s.Color     { return p.Ink }
func pnMuted(p theme.Palette) s.Color   { return p.Muted }
func pnSubtle(p theme.Palette) s.Color  { return p.Subtle }
func pnWarning(p theme.Palette) s.Color { return p.Warning }
func pnSuccess(p theme.Palette) s.Color { return p.Success }
func pnError(p theme.Palette) s.Color   { return p.Error }
func pnAccent(p theme.Palette) s.Color  { return p.Accent }

func pnText(app *state.App, text string, size func() float32, color func(theme.Palette) s.Color, extra ...s.Attr) ui.Element {
	attrs := append([]s.Attr{s.FontSize(size), s.LineHeight(theme.BodyLineHeight), s.TextColor(pnColor(app, color))}, extra...)
	return ui.Text(text).Style(attrs...)
}

func pnLine(app *state.App, text string, size func() float32, color func(theme.Palette) s.Color, extra ...s.Attr) ui.Element {
	return pnText(app, text, size, color, append([]s.Attr{s.SingleLine(true), s.MinWidth(0)}, extra...)...)
}

func pnSection(app *state.App, title string, count int, body func()) {
	sz := panelType(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(16, 12, 0, 12), s.NoShrink(true)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.PaddingBottom(4), s.Align(s.Center)).Children(func() {
			pnText(app, title, sz.Meta, pnMuted, s.FontWeight(s.Medium))
			if count > 0 {
				pnText(app, fmt.Sprint(count), sz.Meta, pnWarning, s.FontWeight(s.Medium))
			}
		})
		body()
	})
}

func panelType(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func pnActivate(el ui.Element, run func()) ui.Element {
	return el.Role(ui.RoleButton).Focusable().OnClick(run).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
			return false
		}
		run()
		return true
	})
}

func pnRowButton(app *state.App, key, label string, run func(), attrs []s.Attr, body func(hover *ui.Signal[bool])) ui.Element {
	hover := ui.NewSignal(false)
	base := append([]s.Attr{s.Gap(8), s.Align(s.Center), s.MinWidth(0), s.MinHeight(24), s.Radius(6), s.Cursor(s.CursorPointer), s.Background(func() s.Color {
		if hover.Get() {
			return app.Palette.Get().Hover
		}
		return s.Transparent
	})}, attrs...)
	el := ui.Row().Style(base...).Key(key).Label(label).OnHover(hover.Set)
	pnActivate(el, run)
	return el.Children(func() { body(hover) })
}

func pnLink(app *state.App, key, label string, run func(), iconName string) ui.Element {
	sz := panelType(app)
	hover := ui.NewSignal(false)
	el := ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true), s.Cursor(s.CursorPointer), s.Radius(4)).
		Key(key).Label(label).OnHover(hover.Set)
	pnActivate(el, run)
	color := pnColor(app, func(p theme.Palette) s.Color {
		if hover.Get() {
			return p.Ink
		}
		return p.Accent
	})
	return el.Children(func() {
		if iconName != "" {
			icons.Icon(iconName).Style(s.Width(12), s.Height(12), s.TextColor(color))
		}
		ui.Text(label).Style(s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(color), s.SingleLine(true))
	})
}

func pnSwitch(app *state.App, key, label, tip string, on func() bool, toggle func()) ui.Element {
	x := ui.AnimateTo(func() float32 {
		if on() {
			return 18
		}
		return 2
	}, ui.Animation{Duration: 180 * time.Millisecond, Ease: ui.EaseOut})
	track := ui.Box().Style(
		s.Width(36), s.Height(20), s.Radius(10), s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.Background(pnColor(app, func(p theme.Palette) s.Color {
			if on() {
				return p.Accent
			}
			return p.LineActive
		})),
	).Key(key).Label(label).Checked(on)
	if tip != "" {
		track.Tooltip(tip)
	}
	pnActivate(track, toggle)
	track.Role(ui.RoleSwitch)
	return track.Children(func() {
		ui.Box().Style(
			s.Position(s.Absolute), s.Top(2), s.Left(func() float32 { return x.Get() }),
			s.Width(16), s.Height(16), s.Radius(8),
			s.Background(pnColor(app, func(p theme.Palette) s.Color {
				if on() && !p.Dark {
					return p.Paper
				}
				return p.Ink.Mix(p.Paper, pnKnobMix(p))
			})),
		)
	})
}

func pnKnobMix(p theme.Palette) float32 {
	if p.Dark {
		return 0.05
	}
	return 1
}

func pnBars(app *state.App, rows int, height float32) {
	pulse := ui.Loop(1600*time.Millisecond, ui.Bounce(ui.EaseInOut))
	widths := []float32{60, 40, 50}
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Width(s.Fill), s.Height(height), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(s.Percent(widths[i%3])), s.Height(12), s.Radius(6),
					s.Background(pnColor(app, func(p theme.Palette) s.Color { return p.Hover })),
					s.Opacity(func() float32 { return 0.55 + 0.45*pulse.Get() }),
				)
			})
		}
	})
}

func pnPending[T any](app *state.App, r *pnRead[T], key string, rows int, retry func()) {
	sz := panelType(app)
	if !r.failed {
		pnBars(app, rows, 24)
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Padding(12, 0), s.Align(s.Center), s.Wrap(true)).Children(func() {
		pnText(app, fmt.Sprintf(i18n.T("botpanel.loadFailed"), r.err), sz.Meta, pnError, s.Grow(1), s.MinWidth(0))
		pnLink(app, key, i18n.T("botpanel.retry"), retry, "")
	})
}

func pnDim(on bool) s.Attr {
	if on {
		return s.Opacity(0.5)
	}
	return s.Opacity(1)
}

func pnEmpty(app *state.App, text string) {
	sz := panelType(app)
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(24), s.Align(s.Center)).Children(func() {
		pnText(app, text, sz.Meta, pnSubtle)
	})
}
