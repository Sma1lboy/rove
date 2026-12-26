package settings

import (
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type perApp[T any] struct {
	mu  sync.Mutex
	all map[*state.App]*T
}

func (p *perApp[T]) of(app *state.App, build func() *T) *T {
	p.mu.Lock()
	defer p.mu.Unlock()
	if v := p.all[app]; v != nil {
		return v
	}
	if p.all == nil {
		p.all = map[*state.App]*T{}
	}
	v := build()
	p.all[app] = v
	return v
}

func (l *loader[T]) visit() {
	switch l.loaded.Peek() {
	case 1:
		l.reload()
	case 2:
		l.reset()
	default:
		l.ensure()
	}
}

func everyVisible(c *ui.Context, every time.Duration, fn func()) {
	var cancel func()
	stop := func() {
		if cancel != nil {
			cancel()
			cancel = nil
		}
	}
	var arm func()
	arm = func() {
		cancel = c.After(every, func() {
			fn()
			arm()
		})
	}
	if !c.WindowHidden().Peek() {
		arm()
	}
	ui.Watch(func() bool { return c.WindowHidden().Get() }, func(hidden, was bool) {
		if hidden == was {
			return
		}
		stop()
		if !hidden {
			fn()
			arm()
		}
	})
	ui.OnCleanup(stop)
}

func pageScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func paint(app *state.App, pick func(p theme.Palette) s.Color) func() s.Color {
	return func() s.Color { return pick(app.Palette.Get()) }
}

func inkTone(p theme.Palette) s.Color     { return p.Ink }
func mutedTone(p theme.Palette) s.Color   { return p.Muted }
func subtleTone(p theme.Palette) s.Color  { return p.Subtle }
func warningTone(p theme.Palette) s.Color { return p.Warning }
func successTone(p theme.Palette) s.Color { return p.Success }
func linkTone(p theme.Palette) s.Color    { return p.Accent.Mix(p.Ink, 0.15) }
func errorTone(p theme.Palette) s.Color   { return p.Error.Mix(p.Ink, 0.15) }

func metaText(app *state.App, text func() string, tone func(p theme.Palette) s.Color) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(pageScale(app).Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(paint(app, tone)),
	)
}

func pageErrorLine(app *state.App, text func() string) {
	ui.Show(func() bool { return text() != "" }, func() {
		metaText(app, text, errorTone).Selectable()
	})
}

func codeNote(app *state.App, text func() string, tone func(p theme.Palette) s.Color) ui.Element {
	return codeText(app, text).Style(
		s.FontSize(pageScale(app).Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(paint(app, tone)),
	)
}

type pageButtonLook struct {
	tone     string
	height   float32
	disabled func() bool
}

func pageButton(app *state.App, key string, label func() string, look pageButtonLook, onClick func()) ui.Element {
	height := look.height
	if height == 0 {
		height = 28
	}
	inset := float32(12)
	switch {
	case height <= 24:
		inset = 8
	case height >= 32:
		inset = 16
	}
	hovered := ui.NewSignal(false)
	lit := func() bool { return hovered.Get() && (look.disabled == nil || !look.disabled()) }
	solid := look.tone == "primary" || look.tone == "danger"
	fill := func(p theme.Palette) s.Color {
		base := p.Accent
		if look.tone == "danger" {
			base = p.Error
		}
		if lit() {
			return base.Mix(p.Ink, 0.12)
		}
		return base
	}
	el := ui.Button(label).Key(key).OnHover(hovered.Set).OnClick(onClick)
	if look.disabled != nil {
		el.Disabled(look.disabled)
	}
	return el.Style(
		s.Height(height), s.Padding(0, inset), s.Radius(8), s.NoShrink(true),
		s.FontSize(pageScale(app).Meta), s.FontWeight(s.Medium), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color {
			switch {
			case solid:
				return fill(p)
			case lit():
				return p.Menu
			}
			return p.Inset
		})),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color {
			switch {
			case solid:
				return fill(p)
			case lit():
				return p.LineActive
			}
			return p.Line
		})),
		s.TextColor(paint(app, func(p theme.Palette) s.Color {
			if solid {
				return p.Paper
			}
			return p.Ink
		})),
		s.Hover(), s.Pressed(), s.Disabled(s.Opacity(0.5)),
	)
}

func bareButton(key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	el := ui.ButtonBase().Key(key).Label(label).Group().OnClick(onClick)
	if disabled != nil {
		el.Disabled(disabled)
	}
	return el.Style(s.Cursor(s.CursorPointer), s.Disabled(s.Opacity(0.5), s.Cursor(s.CursorDefault)))
}

func pageLink(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	return bareButton(key, label, disabled, onClick).Style(s.NoShrink(true)).Children(func() {
		metaText(app, label, linkTone).Style(s.GroupHover(s.Underline(true)))
	})
}

func pageIconButton(app *state.App, key, icon string, label func() string, glyph float32, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return bareButton(key, label, nil, onClick).OnHover(hovered.Set).Tooltip(label).Style(
		s.Width(28), s.Height(28), s.Radius(999), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.Background(paint(app, func(p theme.Palette) s.Color {
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		})),
	).Children(func() {
		icons.Icon(icon).Style(
			s.Width(glyph), s.Height(glyph),
			s.TextColor(paint(app, func(p theme.Palette) s.Color {
				if hovered.Get() {
					return p.Ink
				}
				return p.Subtle
			})),
		)
	})
}

type pageMenuItem struct {
	label  string
	danger bool
	run    func()
}

func pageMore(app *state.App, key string, label func() string, items func() []pageMenuItem) {
	pageIconButton(app, key, "dots", label, 14, func() {}).PopoverMenuButton(func(menu *ui.Menu) {
		for _, item := range items() {
			row := menu.Item(item.label).OnClick(item.run)
			if item.danger {
				row.Danger()
			}
		}
	})
}

func pageIconRow(app *state.App, key, icon string, label func() string, disabled func() bool, onClick func()) {
	tone := s.TextColor(paint(app, func(p theme.Palette) s.Color { return p.Accent }))
	bareButton(key, label, disabled, onClick).Style(
		s.Width(s.Fill), s.MinHeight(36), s.Gap(8), s.Align(s.Center), s.Justify(s.Start), s.Radius(8),
	).Children(func() {
		icons.Icon(icon).Style(s.Width(14), s.Height(14), s.NoShrink(true), tone)
		ui.Text(label).Style(s.FontSize(pageScale(app).Meta), tone, s.GroupHover(s.Underline(true)))
	})
}

func pageInputStyle(app *state.App, mono bool) s.Attr {
	base := s.Of(
		s.Height(32), s.Padding(0, 12), s.Radius(8), s.Grow(1), s.MinWidth(0),
		s.FontSize(pageScale(app).Meta), s.Background(s.Transparent), s.BorderWidth(1),
		s.TextColor(paint(app, inkTone)), s.PlaceholderColor(paint(app, subtleTone)),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
		s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		s.Focused(s.BorderColor(s.Palette.Focus)),
	)
	if mono {
		return s.Of(base, s.Font(theme.MonoFont))
	}
	return base
}

func insetBox(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Radius(8), s.Padding(8, 12), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Paper })),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
	)
}

func briefBox(app *state.App, text string) {
	ui.ScrollView().Style(insetBox(app), s.MaxHeight(280)).Children(func() {
		ui.Text(text).Style(
			s.Font(theme.MonoFont), s.FontSize(pageScale(app).Mono), s.LineHeight(1.5), s.TextColor(paint(app, inkTone)),
		).Selectable()
	})
}

func pendingBars(app *state.App, rows int, height float32) {
	widths := []float32{60, 40, 50}
	ui.Column().Style(s.Width(s.Fill)).Busy(true).Label(tr("settings.loading")).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Width(s.Fill), s.Height(height), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(s.Percent(widths[i%len(widths)])), s.Height(12), s.Radius(8),
					s.Background(paint(app, func(p theme.Palette) s.Color { return p.Hover })),
				)
			})
		}
	})
}

func pagePending[T any](app *state.App, l *loader[T], key, failedKey string, rows int, height float32) {
	ui.Show(func() bool { return l.loaded.Get() == 0 }, func() {
		pendingBars(app, rows, height)
	})
	ui.Show(func() bool { return l.loaded.Get() == 2 }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(12), s.GapY(8), s.Padding(12, 0), s.Align(s.Center)).Children(func() {
			metaText(app, func() string { return tf(failedKey, "error", l.err.Get()) }, errorTone)
			pageButton(app, key+":retry", tr("settings.retry"), pageButtonLook{}, l.reset)
		})
	})
}

func pageSwitch(key string, label func() string, on func() bool, flip func(next bool, failed func())) {
	settled := func() bool { return ui.Untrack(on) }
	sig := ui.NewSignal(settled())
	ui.Watch(sig.Get, func(next, _ bool) {
		if next != settled() {
			flip(next, func() { sig.Set(settled()) })
		}
	})
	ui.Watch(on, func(next, _ bool) { sig.Set(next) })
	ui.Switch(sig, "").Key(key).Label(label)
}

func pageDialog(app *state.App, open *ui.Signal[bool], width float32, title func() string, body func()) {
	ui.DialogBase(open, func(backdrop, panel ui.Element) {
		c := ui.Current()
		backdrop.Style(
			s.Justify(s.Start), s.Background(s.RGBA(10, 10, 9, 0.62)),
			s.PaddingTop(func() float32 { return c.Size().Get().Height * 0.12 }),
		)
		panel.Label(title).Style(
			s.Width(func() float32 { return min(width, c.Size().Get().Width-32) }),
			s.MaxHeight(func() float32 { return c.Size().Get().Height * 0.76 }),
			s.Padding(23), s.Gap(16), s.Radius(12), s.BorderWidth(1),
			s.Background(paint(app, func(p theme.Palette) s.Color { return p.Sidebar })),
			s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		)
		ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Gap(12), s.Align(s.Center)).Children(func() {
			ui.Text(title).Style(
				s.Grow(1), s.MinWidth(0), s.FontSize(pageScale(app).Display), s.LineHeight(theme.BodyLineHeight),
				s.FontWeight(s.Semibold), s.TextColor(paint(app, inkTone)),
			)
			pageIconButton(app, "dialog-close", "close", tr("settings.close"), 14, func() { open.Set(false) })
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Padding(2)).Children(body)
		})
	})
}

func pageConfirm(app *state.App, key string, title, body, action func() string, busy func() bool, onCancel, onConfirm func()) {
	var cancel ui.Element
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(4), s.Padding(15), s.Radius(12), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Inset })),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
	).OnKey(func(k ui.KeyEvent) bool {
		if k.Key != ui.KeyEscape || k.Mods != 0 || busy() {
			return false
		}
		onCancel()
		return true
	}).Children(func() {
		if title != nil {
			ui.Text(title).Style(
				s.FontSize(pageScale(app).Body), s.FontWeight(s.Semibold), s.TextColor(paint(app, inkTone)),
			)
		}
		metaText(app, body, subtleTone)
		ui.Row().Style(s.Width(s.Fill), s.MarginTop(12), s.Gap(8), s.Wrap(true), s.Justify(s.End)).Children(func() {
			cancel = pageButton(app, key+":cancel", tr("settings.cancel"), pageButtonLook{height: 32, disabled: busy}, onCancel)
			pageButton(app, key+":confirm", action, pageButtonLook{tone: "danger", height: 32, disabled: busy}, onConfirm)
		})
	})
	ui.AfterFrame(func() {
		if cancel.Valid() {
			cancel.Focus()
			cancel.ScrollIntoView(ui.ScrollIntoViewOptions{Align: s.End})
		}
	})
}

func pageCopyButton(app *state.App, key string, label, copied func() string, text string) {
	c := ui.Current()
	done := ui.NewSignal(false)
	cancel := func() {}
	ui.OnCleanup(func() { cancel() })
	pageButton(app, key, func() string {
		if done.Get() {
			return copied()
		}
		return label()
	}, pageButtonLook{height: 24}, func() {
		c.WriteClipboard(text)
		cancel()
		done.Set(true)
		cancel = c.After(1500*time.Millisecond, func() { done.Set(false) })
	})
}
