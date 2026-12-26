package toolcard

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type rowState uint8

const (
	rowDone rowState = iota
	rowRunning
	rowWaiting
	rowFailed
	rowDeclined
)

type colorRole uint8

const (
	roleSubtle colorRole = iota
	roleAccent
	roleWarning
	roleError
)

func roleColor(p theme.Palette, r colorRole) s.Color {
	switch r {
	case roleAccent:
		return p.Accent
	case roleWarning:
		return p.Warning
	case roleError:
		return p.Error
	}
	return p.Subtle
}

type status struct {
	state rowState
	text  string
	role  colorRole
}

func statusOf(t feature.ToolData, info toolInfo) status {
	if info.kind == kindAsk {
		outcome := askOutcomeOf(t.Output)
		if t.Running {
			return status{rowWaiting, i18n.Peek("toolcard.waiting"), roleWarning}
		}
		if outcome == askSaid && (t.Declined || t.Failed) {
			msg := i18n.Peek("toolcard.said")
			if len(askedAnswers(t.Output)) > 0 {
				msg = i18n.Peek("toolcard.saidRest")
			}
			return status{rowDeclined, msg, roleSubtle}
		}
		if t.Declined {
			switch outcome {
			case askSkipped:
				return status{rowDeclined, i18n.Peek("toolcard.skipped"), roleSubtle}
			case askHeld, askApprovalHeld:
				return status{rowDeclined, i18n.Peek("toolcard.keptOpen"), roleSubtle}
			}
			return status{rowDeclined, i18n.Peek("toolcard.noAnswer"), roleSubtle}
		}
		if t.Failed {
			return status{rowFailed, i18n.Peek("toolcard.askFailed"), roleError}
		}
		return status{rowDone, "", roleSubtle}
	}
	if t.Declined {
		return status{rowDeclined, i18n.Peek("toolcard.declined"), roleSubtle}
	}
	if t.Failed {
		return status{rowFailed, i18n.Peek("toolcard.failed"), roleError}
	}
	if t.Running {
		return status{rowRunning, i18n.Peek("toolcard.running"), roleAccent}
	}
	return status{rowDone, "", roleSubtle}
}

func accessibleLabel(info toolInfo, st status) string {
	parts := []string{info.label}
	if info.summary != "" {
		parts = append(parts, info.summary)
	}
	if st.text != "" && st.state != rowRunning {
		parts = append(parts, st.text)
	}
	return strings.Join(parts, " ")
}

func rowAttrs(app *state.App, hovered *ui.Signal[bool]) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.MinHeight(28),
		s.Radius(8), s.Gap(8), s.Align(s.Center), s.NoWrap(true),
		s.Background(func() s.Color {
			if hovered != nil && hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.Pressed(s.Background(s.Palette.SurfacePressed)),
	)
}

func view(app *state.App, t feature.ToolData) {
	info := describe(t)
	st := statusOf(t, info)
	ui.Row().Key("tool:" + t.CallID).Style(rowAttrs(app, nil)).
		Label(accessibleLabel(info, st)).Tooltip(info.tip).
		Children(func() { rowBody(app, t, info, st) })
}
func rowBody(app *state.App, t feature.ToolData, info toolInfo, st status) {
	ui.Row().Style(
		s.Width(16), s.Height(16), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		switch st.state {
		case rowRunning:
			runningDots(app)
		case rowWaiting:
			ui.Spinner().Style(
				s.Width(12), s.Height(12),
				s.TextColor(func() s.Color { return roleColor(app.Palette.Get(), st.role) }),
			)
		default:
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(3),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					if st.state == rowFailed {
						return p.Error
					}
					return p.LineActive
				}),
			)
		}
	})
	nameAttrs := []s.Attr{
		s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	}
	if info.summary == "" {
		nameAttrs = append(nameAttrs, s.Grow(1), s.MinWidth(0))
	} else {
		nameAttrs = append(nameAttrs, s.NoShrink(true))
	}
	ui.Text(info.label).Style(nameAttrs...)
	if info.summary != "" {
		ui.Text(info.summary).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				return p.Subtle
			}),
		)
	}
	if st.state == rowRunning {
		if started, ok := parseToolTime(t.At); ok {
			now := ui.NewSignal(time.Now())
			stop := repeatAfter(app, time.Second, func() { now.Set(time.Now()) })
			ui.OnCleanup(stop)
			ui.Text(func() string { return toolRunFor(now.Get().Sub(started)) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	}
	if st.text != "" && st.state != rowRunning {
		ui.Text(st.text).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true), s.NoShrink(true),
			s.TextColor(func() s.Color { return roleColor(app.Palette.Get(), st.role) }),
		)
	}
}

func repeatAfter(app *state.App, delay time.Duration, fn func()) func() {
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
	if raw == "" {
		return time.Time{}, false
	}
	ts, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		ts, err = time.Parse(time.RFC3339, raw)
	}
	if err != nil {
		return time.Time{}, false
	}
	return ts, true
}

func toolRunFor(d time.Duration) string {
	secs := int(d / time.Second)
	if secs < 1 {
		secs = 1
	}
	if secs < 60 {
		return fmt.Sprintf("%ds", secs)
	}
	return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
}

func runningDots(app *state.App) {
	phase := ui.NewSignal(0)
	stop := repeatAfter(app, 120*time.Millisecond, func() { phase.Set((phase.Peek() + 1) % 3) })
	ui.OnCleanup(stop)
	ui.Row().Style(s.Width(14), s.Height(12), s.Gap(2), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		for i := range 3 {
			idx := i
			ui.Box().Style(
				s.Width(3), s.Height(3), s.Radius(999),
				s.Background(func() s.Color { return app.Palette.Get().Accent }),
				s.Opacity(func() float32 {
					if phase.Get() == idx {
						return 1
					}
					return 0.3
				}),
			)
		}
	})
}
