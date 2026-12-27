package bots

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	listScrim      = s.RGBA(10, 10, 9, 0.62)
	listArchiveOff = ui.MustParseSVG([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h11a2 2 0 1 1 0 4h-7m-4 0h-3a2 2 0 0 1 -.826 -3.822"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 1.824 -1.18m.176 -3.82v-7"/><path d="M10 12h2"/><path d="M3 3l18 18"/></svg>`))
)

func listInk(pal theme.Palette) s.Color        { return pal.Ink }
func listMuted(pal theme.Palette) s.Color      { return pal.Muted }
func listSubtle(pal theme.Palette) s.Color     { return pal.Subtle }
func listErrorColor(pal theme.Palette) s.Color { return pal.Error }

func listText(app *state.App, text func() string, size func() float32, color func(theme.Palette) s.Color, attrs ...s.Attr) ui.Element {
	el := ui.Text(text)
	el.Style(append([]s.Attr{s.FontSize(size), s.MinWidth(0), s.LineHeight(1.3), s.TextColor(func() s.Color { return color(app.Palette.Get()) })}, attrs...)...)
	return el
}

func listStr(app *state.App, text string, size func() float32, color func(theme.Palette) s.Color, attrs ...s.Attr) ui.Element {
	return listText(app, kit.Fixed(text), size, color, attrs...)
}

func listButton(app *state.App, key string, label func() string, tone kit.Tone, large bool, disabled func() bool, onClick func()) ui.Element {
	el := kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: tone, Disabled: disabled, OnClick: onClick})
	if large {
		el.Style(s.Height(32), s.PaddingX(16))
	}
	return el
}

func listPress(el ui.Element, run func()) ui.Element {
	return el.Role(ui.RoleButton).Focusable().OnClick(run).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
			return false
		}
		run()
		return true
	})
}

func listHover(app *state.App, radius float32, rest func(theme.Palette) s.Color) s.Attr {
	pal := app.Palette.Get()
	base := s.Transparent
	if rest != nil {
		base = rest(pal)
	}
	attrs := []s.Attr{s.Radius(radius), s.Cursor(s.CursorPointer), s.Background(base), s.BorderWidth(1), s.BorderColor(s.Transparent), s.FocusVisible(s.BorderColor(pal.Accent))}
	if rest == nil {
		attrs = append(attrs, s.Hover(s.Background(pal.Hover)))
	}
	return s.Of(attrs...)
}

func listInput(app *state.App) s.Attr {
	pal := app.Palette.Get()
	sz := kit.Type(app)
	return s.Of(
		s.Width(s.Fill), s.Height(32), s.PaddingX(12), s.Radius(8), s.FontSize(sz.Meta),
		s.TextColor(pal.Ink), s.Background(pal.Inset), s.PlaceholderColor(pal.Subtle),
		s.BorderWidth(1), s.BorderColor(s.Transparent), s.FocusWithin(s.BorderColor(pal.Accent)), s.FocusVisible(s.BorderColor(pal.Accent)),
	)
}

func listArea(app *state.App) s.Attr {
	return s.Of(listInput(app), s.Height(s.Auto), s.MinHeight(96), s.MaxHeight(192), s.PaddingY(8), s.LineHeight(1.45))
}

func listTransition(d time.Duration) s.Attr {
	return ui.Animate(&ui.Transition{Animation: ui.Animation{Duration: d}, Colors: true, Opacity: true, Pose: true})
}

func listDialog(app *state.App, open *ui.Signal[bool], label func() string, fn func()) {
	ui.DialogBase(open, func(back, panel ui.Element) {
		window := ui.Current().Size()
		back.Style(
			s.Justify(s.Start), s.Align(s.Center), s.Background(listScrim),
			s.PaddingTop(func() float32 { return window.Get().Height * 0.12 }),
			s.Enter(s.Opacity(0)), s.Exit(s.Opacity(0)), listTransition(160*time.Millisecond),
		)
		panel.Label(label).Style(
			s.Width(440), s.MaxWidth(s.Percent(94)), s.MaxHeight(s.Percent(86)), s.Padding(23), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(func() s.BoxShadow {
				alpha := float32(0.18)
				if app.Palette.Get().Dark {
					alpha = 0.6
				}
				return s.BoxShadow{Y: 20, Blur: 56, Color: s.RGBA(0, 0, 0, alpha)}
			}),
			s.Enter(s.Opacity(0), s.Translate(0, 4)), listTransition(160*time.Millisecond),
		)
		fn()
	})
}

func listDialogHead(app *state.App, title func() string, key string, close func()) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.NoShrink(true)).Children(func() {
		listText(app, title, sz.Display, listInk, s.FontWeight(s.Semibold), s.Grow(1))
		kit.CloseButton(app, key, close)
	})
}

func listDialogBody(fn func()) {
	ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1), s.Gap(12)).Children(fn)
}

func listActions(fn func()) {
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Align(s.Center), s.Gap(8), s.NoShrink(true), s.Wrap(true)).Children(fn)
}

func listError(app *state.App, text func() string) {
	sz := kit.Type(app)
	ui.Show(func() bool { return text() != "" }, func() {
		listText(app, text, sz.Meta, listErrorColor, s.Wrap(true)).Role(ui.RoleAlert)
	})
}

func listIcon(app *state.App, name string, size float32) {
	icons.Icon(name).Style(s.Width(size), s.Height(size), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
}
