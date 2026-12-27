package settings

import (
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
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

func paint(app *state.App, pick func(p theme.Palette) s.Color) func() s.Color {
	return func() s.Color { return pick(app.Palette.Get()) }
}

func inkTone(p theme.Palette) s.Color     { return p.Ink }
func mutedTone(p theme.Palette) s.Color   { return p.Muted }
func subtleTone(p theme.Palette) s.Color  { return p.Subtle }
func warningTone(p theme.Palette) s.Color { return p.Warning }
func linkTone(p theme.Palette) s.Color    { return p.Accent.Mix(p.Ink, 0.15) }
func errorTone(p theme.Palette) s.Color   { return p.Error.Mix(p.Ink, 0.15) }

func metaText(app *state.App, text func() string, tone func(p theme.Palette) s.Color) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(paint(app, tone)),
	)
}

func pageErrorLine(app *state.App, text func() string) {
	ui.Show(func() bool { return text() != "" }, func() {
		metaText(app, text, errorTone).Selectable()
	})
}

func codeNote(app *state.App, text func() string, tone func(p theme.Palette) s.Color) ui.Element {
	return codeText(app, text).Style(
		s.FontSize(kit.Type(app).Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(paint(app, tone)),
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

func pageIconRow(app *state.App, key, icon string, label func() string, disabled func() bool, onClick func()) {
	tone := s.TextColor(paint(app, func(p theme.Palette) s.Color { return p.Accent }))
	bareButton(key, label, disabled, onClick).Style(
		s.Width(s.Fill), s.MinHeight(36), s.Gap(8), s.Align(s.Center), s.Justify(s.Start), s.Radius(8),
	).Children(func() {
		icons.Icon(icon).Style(s.Width(14), s.Height(14), s.NoShrink(true), tone)
		ui.Text(label).Style(s.FontSize(kit.Type(app).Meta), tone, s.GroupHover(s.Underline(true)))
	})
}

func pageInputStyle(app *state.App, mono bool) s.Attr {
	base := s.Of(
		s.Height(32), s.Padding(0, 12), s.Radius(8), s.Grow(1), s.MinWidth(0),
		s.FontSize(kit.Type(app).Meta), s.Background(s.Transparent), s.BorderWidth(1),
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
			s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono), s.LineHeight(1.5), s.TextColor(paint(app, inkTone)),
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
			kit.Button(app, kit.ButtonProps{Key: key + ":retry", Label: tr("settings.retry"), OnClick: l.reset})
		})
	})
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
				s.Grow(1), s.MinWidth(0), s.FontSize(kit.Type(app).Display), s.LineHeight(theme.BodyLineHeight),
				s.FontWeight(s.Semibold), s.TextColor(paint(app, inkTone)),
			)
			kit.IconButton(app, kit.IconButtonProps{Key: "dialog-close", Icon: "close", Label: tr("settings.close"), IconSize: 14, OnClick: func() { open.Set(false) }})
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Padding(2)).Children(body)
		})
	})
}

func pageConfirm(app *state.App, key string, title, body, action func() string, danger bool, busy func() bool, onCancel, onConfirm func()) {
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(4), s.Padding(15), s.Radius(12), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Inset })),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
	).Key(key).OnKey(func(k ui.KeyEvent) bool {
		if k.Key != ui.KeyEscape || k.Mods != 0 {
			return false
		}
		if !busy() {
			onCancel()
		}
		return true
	}).Children(func() {
		if title != nil {
			ui.Text(title).Style(
				s.FontSize(kit.Type(app).Body), s.FontWeight(s.Semibold), s.TextColor(paint(app, inkTone)),
			)
		}
		metaText(app, body, subtleTone)
		ui.Row().Style(s.Width(s.Fill), s.MarginTop(12), s.Gap(8), s.Wrap(true), s.Justify(s.End)).Children(func() {
			cancel := kit.Button(app, kit.ButtonProps{Key: key + ":cancel", Label: tr("settings.cancel"), Height: 32, Disabled: busy, OnClick: onCancel})
			cancel.AutoFocus()
			tone := kit.Primary
			if danger {
				tone = kit.Danger
			}
			kit.Button(app, kit.ButtonProps{Key: key + ":confirm", Label: action, Tone: tone, Height: 32, Disabled: busy, OnClick: onConfirm})
		})
	})
}

func pageCopyButton(app *state.App, key string, label, copied func() string, text string) {
	c := ui.Current()
	done := ui.NewSignal(false)
	cancel := func() {}
	ui.OnCleanup(func() { cancel() })
	kit.Button(app, kit.ButtonProps{Key: key, Label: func() string {
		if done.Get() {
			return copied()
		}
		return label()
	}, Height: 24, OnClick: func() {
		c.WriteClipboard(text)
		cancel()
		done.Set(true)
		cancel = c.After(1500*time.Millisecond, func() { done.Set(false) })
	}})
}
