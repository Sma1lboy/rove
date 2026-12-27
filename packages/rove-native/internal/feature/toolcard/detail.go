package toolcard

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	editShown   = 14
	outputShown = 8
)

// opened keeps a row open across the rebuilds a streaming turn causes. UI thread only.
var opened = map[string]*ui.Signal[bool]{}

func openSignal(id string) *ui.Signal[bool] {
	open := opened[id]
	if open == nil {
		open = ui.NewSignal(false)
		opened[id] = open
	}
	return open
}

func mono(app *state.App, color func(theme.Palette) s.Color) s.Attr {
	return s.Of(
		s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func muted(p theme.Palette) s.Color  { return p.Muted }
func subtle(p theme.Palette) s.Color { return p.Subtle }
func failed(p theme.Palette) s.Color { return p.Error }

func view(app *state.App, t feature.ToolData) {
	r := describe(t)
	label := strings.TrimSpace(r.name + " " + r.summary)
	if r.full == "" && len(r.edit) == 0 && len(r.tail) == 0 {
		ui.Row().Key("tool:"+t.CallID).Label(label).Style(
			s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center), s.NoWrap(true),
		).Children(func() {
			lead(app, r, t.Running, false, nil)
			line(app, t, r)
		})
		return
	}
	open := openSignal(t.CallID)
	ui.Watch(open.Get, func(v, prev bool) {
		if v != prev && app.HoldPlace != nil {
			app.HoldPlace()
		}
	})
	hovered := ui.NewSignal(false)
	co := ui.CollapsibleBase(open)
	co.Trigger.Key("tool:"+t.CallID).Label(label).OnHover(hovered.Set).Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center), s.NoWrap(true),
		s.Margin(0, -8), s.Padding(0, 8), s.Radius(8),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		lead(app, r, t.Running, true, open)
		line(app, t, r)
	})
	co.Panel(func(panel ui.Element) {
		panel.Style(s.Width(s.Fill), s.Padding(0, 0, 0, 24))
		body(app, t, r)
	})
}

func lead(app *state.App, r row, running, fold bool, open *ui.Signal[bool]) {
	ui.Row().Style(
		s.Width(16), s.Height(16), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		switch {
		case running && !r.waiting:
			runningDots(app)
		case fold:
			icons.Icon("chevron-right").Style(
				s.Width(13), s.Height(13),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.Dynamic(func() s.Attr {
					if open.Get() {
						return s.Rotate(90)
					}
					return s.Attr{}
				}),
			)
		default:
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(3),
				s.Background(func() s.Color {
					if r.broke {
						return app.Palette.Get().Error
					}
					return app.Palette.Get().LineActive
				}),
			)
		}
	})
}

func line(app *state.App, t feature.ToolData, r row) {
	name := []s.Attr{mono(app, muted), s.MinWidth(0)}
	if r.summary == "" {
		name = append(name, s.Grow(1))
	} else {
		name = append(name, s.NoShrink(true))
	}
	ui.Text(r.name).Style(name...)
	if r.summary != "" {
		ui.Text(r.summary).Style(mono(app, subtle), s.Grow(1), s.MinWidth(0))
	}
	if started, ok := parseToolTime(t.At); ok && t.Running && !r.waiting {
		now := ui.NewSignal(time.Now())
		ui.OnCleanup(repeatAfter(time.Second, func() { now.Set(time.Now()) }))
		ui.Text(func() string { return toolRunFor(now.Get().Sub(started)) }).Style(mono(app, subtle), s.NoShrink(true))
	}
	if r.broke {
		key := "toolcard.failed"
		if r.question {
			key = "toolcard.askFailed"
		}
		ui.Text(func() string { return i18n.T(key) }).Style(mono(app, failed), s.NoShrink(true))
	}
	if r.note != "" {
		ui.Text(func() string { return i18n.T(r.note) }).Style(mono(app, subtle), s.NoShrink(true))
	}
}

func block(app *state.App, children func()) {
	ui.Column().Style(
		s.Width(s.Fill), s.Margin(4, 0), s.MaxHeight(240), s.Overflow(s.Scroll), s.Padding(8), s.Radius(6),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(children)
}

func blockText(app *state.App, text string, color func(theme.Palette) s.Color) {
	ui.Text(text).Selectable().Style(
		s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Meta), s.LineHeight(1.45), s.Wrap(true),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func body(app *state.App, t feature.ToolData, r row) {
	if r.full != "" {
		block(app, func() { blockText(app, r.full, muted) })
	}
	if len(r.edit) > 0 {
		block(app, func() {
			for _, l := range r.edit[:min(editShown, len(r.edit))] {
				if l.add {
					blockText(app, "+ "+l.text, func(p theme.Palette) s.Color { return p.DiffAdded })
				} else {
					blockText(app, "- "+l.text, func(p theme.Palette) s.Color { return p.DiffRemoved })
				}
			}
			if more := len(r.edit) - editShown; more > 0 {
				blockText(app, fmt.Sprintf("… +%d", more), subtle)
			}
		})
	}
	if len(r.tail) > 0 {
		block(app, func() {
			tail := r.tail
			if more := len(tail) - outputShown; more > 0 {
				blockText(app, fmt.Sprintf("… +%d", more), subtle)
				tail = tail[more:]
			}
			text := strings.Join(tail, "\n")
			if t.Running {
				text += strings.Repeat("\n", outputShown-len(tail))
			}
			blockText(app, text, muted)
		})
	}
}

func repeatAfter(delay time.Duration, fn func()) func() {
	c := ui.Current()
	if c == nil {
		return func() {}
	}
	var cancel func()
	var arm func()
	arm = func() {
		cancel = c.After(delay, func() {
			fn()
			arm()
		})
	}
	arm()
	return func() {
		if cancel != nil {
			cancel()
		}
	}
}

func parseToolTime(raw string) (time.Time, bool) {
	ts, err := time.Parse(time.RFC3339Nano, raw)
	return ts, err == nil
}

func toolRunFor(d time.Duration) string {
	secs := max(1, int(d/time.Second))
	switch {
	case secs < 60:
		return fmt.Sprintf("%ds", secs)
	case secs < 3600:
		return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
	}
	return fmt.Sprintf("%dh %02dm", secs/3600, secs/60%60)
}

func runningDots(app *state.App) {
	phase := ui.NewSignal(0)
	ui.OnCleanup(repeatAfter(120*time.Millisecond, func() { phase.Set((phase.Peek() + 1) % 3) }))
	ui.Row().Style(s.Width(14), s.Height(12), s.Gap(2), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		for i := range 3 {
			ui.Box().Style(
				s.Width(3), s.Height(3), s.Radius(999),
				s.Background(func() s.Color { return app.Palette.Get().Accent }),
				s.Opacity(func() float32 {
					if phase.Get() == i {
						return 1
					}
					return 0.3
				}),
			)
		}
	})
}
