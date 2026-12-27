package files

import (
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type stateText struct {
	tone int
	text string
	key  string
}

func toneColor(ct theme.Palette, tone int) s.Color {
	switch tone {
	case toneAttention:
		return ct.Error.Mix(ct.Ink, 0.15)
	case toneWarning:
		return ct.Warning.Mix(ct.Ink, 0.15)
	case toneSuccess:
		return ct.Success.Mix(ct.Ink, 0.15)
	}
	return ct.Muted
}

func urgency(tone int) int {
	switch tone {
	case toneAttention:
		return 0
	case toneWarning:
		return 1
	}
	return 2
}

func checksView(app *state.App, m *Model, sess *session) ui.Element {
	root := ui.Column().Style(
		s.Width(s.Fill), s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
	root.Children(func() {
		ui.Show(func() bool {
			sess.rev.Get()
			if sess.checksErr != "" {
				return true
			}
			if sess.checksBusy && !sess.checksLoaded && sess.checks == nil {
				return true
			}
			c := sess.checks
			return c != nil && (c.Outcome == "ok" || c.Outcome == "unavailable")
		}, func() {
			ui.DynamicOn(func() string {
				return fmt.Sprintf("%s|%v|%d|%d", i18n.Current(), sess.checksLoaded, sess.rev.Get(), app.Payload.Get().Rev)
			}, func(_ string) {
				m.checksBody(app, sess)
				if c := sess.checks; c != nil && c.Outcome == "ok" {
					m.autoFixLine(app, sess)
					if _, pending, _, _ := checkCounts(c.Checks); pending > 0 {
						m.tickChecks(sess)
					}
				}
			})
		}, func() {})
	})
	return root
}

func (m *Model) checksBody(app *state.App, sess *session) {
	sz := kit.Type(app)
	ct := app.Palette.Peek()
	if sess.checksErr != "" {
		ui.Row().Style(s.Width(s.Fill), s.Padding(6, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(fmt.Sprintf(i18n.Peek("files.checksUnavailable"), sess.checksErr)).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true), s.TextColor(ct.Error.Mix(ct.Ink, 0.15)),
			)
			m.refreshChecksButton(app, sess)
		})
		return
	}
	c := sess.checks
	if c == nil {
		pendingRows(app, 1, 28, 4, 12, 4, 12)
		return
	}
	if c.Outcome == "unavailable" {
		ui.Row().Style(s.Width(s.Fill), s.Padding(6, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(fmt.Sprintf(i18n.Peek("files.checksUnavailable"), c.Detail)).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true), s.TextColor(ct.Muted),
			)
			m.refreshChecksButton(app, sess)
		})
		return
	}
	fail, pending, pass, skipped := checkCounts(c.Checks)
	if c.Total == 0 {
		ui.Row().Style(s.Width(s.Fill), s.Padding(6, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(i18n.Peek("files.checksNone")).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true), s.TextColor(ct.Muted),
			)
			m.refreshChecksButton(app, sess)
		})
		return
	}
	summary := fmt.Sprintf(i18n.Peek("files.checksSummary"), pass+skipped, c.Total)
	var states []stateText
	if fail > 0 {
		states = append(states, stateText{toneAttention, fmt.Sprintf(i18n.Peek("files.checksFailed"), fail), ""})
	}
	if pending > 0 {
		states = append(states, stateText{toneWarning, fmt.Sprintf(i18n.Peek("files.checksRunning"), pending), ""})
	}
	var mergeStates []stateText
	for _, p := range mergeParts(*c) {
		st := stateText{p.tone, i18n.Peek(p.key), p.key}
		mergeStates = append(mergeStates, st)
		states = append(states, st)
	}
	top := -1
	for i, st := range states {
		if top < 0 || urgency(st.tone) < urgency(states[top].tone) {
			top = i
		}
	}
	var rest []stateText
	for i, st := range states {
		if i == top || st.key == "" {
			continue
		}
		rest = append(rest, st)
	}
	expanded := fail > 0 || pending > 0
	if sess.checksTouched {
		expanded = sess.checksOpen.Peek()
	}
	parts := []string{summary}
	for _, st := range states {
		parts = append(parts, st.text)
	}
	hint := strings.Join(parts, " · ")
	hover := ui.NewSignal(false)
	ui.Row().Style(s.Width(s.Fill), s.Height(32), s.Padding(6, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
		toggle := ui.ButtonBase().
			Key("checks-toggle").
			Role(ui.RoleButton).
			Label(hint).
			Expanded(func() bool { return expanded }).
			OnHover(hover.Set).
			OnClick(func() {
				sess.checksTouched = true
				sess.checksOpen.Set(!expanded)
				m.bump(sess)
			}).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(26), s.Gap(8), s.Align(s.Center),
				s.Cursor(s.CursorPointer), s.Radius(6),
			)
		toggle.Children(func() {
			ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				fileIcon("chevron-down").Style(
					s.Width(10), s.Height(10), s.TextColor(ct.Subtle),
					s.Rotate(func() float32 {
						if expanded {
							return 0
						}
						return -90
					}),
				)
			})
			ui.Text(summary).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.NoShrink(true),
				s.TextColor(ct.Ink),
			)
			if top >= 0 {
				ui.Text(states[top].text).Style(
					s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true),
					s.TextColor(toneColor(ct, states[top].tone)),
				)
			} else {
				ui.Box().Style(s.Grow(1))
			}
		})
		m.refreshChecksButton(app, sess)
	})
	if !expanded {
		return
	}
	if len(rest) > 0 {
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Padding(0, 12, 4, 34), s.Gap(8)).Children(func() {
			for _, st := range rest {
				ui.Text(st.text).Style(s.FontSize(sz.Meta), s.TextColor(toneColor(ct, st.tone)))
			}
		})
	}
	now := m.checksNow()
	for _, ck := range c.Checks {
		m.checkRow(app, sess, ck, now)
	}
	if c.Total > len(c.Checks) {
		ui.Text(fmt.Sprintf(i18n.Peek("files.checksMore"), c.Total-len(c.Checks))).Style(
			s.Width(s.Fill), s.Padding(2, 12, 8, 12), s.FontSize(sz.Meta), s.TextColor(ct.Subtle),
		)
	}
}

func (m *Model) refreshChecksButton(app *state.App, sess *session) ui.Element {
	return iconButton(app, "refresh", "files.checksRefresh", "checks-refresh", func() {
		m.loadChecks(sess, true)
	})
}

func (m *Model) checkRow(app *state.App, sess *session, ck prCheck, now int64) {
	sz := kit.Type(app)
	ct := app.Palette.Peek()
	readable := ck.State == "fail" && ck.RunID != nil && *ck.RunID != ""
	key := checkLogKey(ck)
	entry := sess.logs[key]
	shown := entry != nil && entry.open
	icon, tone := "check", toneSuccess
	switch ck.State {
	case "fail":
		icon, tone = "x", toneAttention
	case "pending":
		icon, tone = "dot", toneWarning
	case "skipped":
		icon, tone = "minus", toneMuted
	}
	line := func() {
		ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			if icon == "dot" {
				ui.Box().Style(s.Width(7), s.Height(7), s.Radius(99), s.Background(toneColor(ct, tone)))
			} else {
				fileIcon(icon).Style(s.Width(12), s.Height(12), s.TextColor(toneColor(ct, tone)))
			}
		})
		ui.Text(ck.Name).Style(
			s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true),
			s.TextColor(ct.Ink),
		)
		if timing := checkTiming(ck, now); timing != "" {
			ui.Text(timing).Style(s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true), s.TextColor(ct.Subtle))
		}
	}
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		if readable {
			hover := ui.NewSignal(false)
			btn := ui.ButtonBase().
				Key("check:"+key).
				Role(ui.RoleButton).
				Label(ck.Name+": "+i18n.Peek("files.checksLog")).
				Tooltip(ck.Name).
				Expanded(func() bool { return shown }).
				OnHover(hover.Set).
				OnClick(func() { m.toggleCheckLog(sess, ck) }).
				Style(
					s.Width(s.Fill), s.Height(24), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
					s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if hover.Get() {
							return ct.Hover
						}
						return s.Transparent
					}),
				)
			btn.Children(line)
		} else {
			ui.Row().Style(s.Width(s.Fill), s.Height(24), s.Padding(0, 12), s.Gap(8), s.Align(s.Center)).Children(line)
		}
		if shown && entry != nil {
			ui.Column().Style(s.Width(s.Fill), s.Padding(0, 12, 6, 34)).Children(func() {
				switch {
				case entry.loading:
					pendingRows(app, 2, 16, 0, 0, 0, 0)
				case entry.msg != "":
					ui.Text(entry.msg).Style(
						s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(ct.Subtle),
					)
				default:
					ui.ScrollView().Style(
						s.Width(s.Fill), s.MaxHeight(180), s.Padding(6, 8), s.Radius(6),
						s.BorderWidth(1), s.BorderColor(ct.Line), s.Background(ct.Inset),
					).Children(func() {
						ui.Text(entry.tail).Selectable().Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(1.4), s.Wrap(true),
							s.TextColor(ct.Ink),
						)
					})
				}
			})
		}
	})
}

func (m *Model) tickChecks(s *session) {
	if s.dui.ticking || m.ctx == nil {
		return
	}
	s.dui.ticking = true
	m.ctx.After(time.Second, func() {
		s.dui.ticking = false
		m.bump(s)
	})
}

const autoFixMax = 3

func (m *Model) autoFixLine(app *state.App, sess *session) {
	task, ok := m.stateTask(sess.id)
	if !ok || task.WorkspaceOn != "" {
		return
	}
	sz := kit.Type(app)
	fix := task.AutoFixCi
	label := i18n.Peek("files.autoFixOn")
	stopped := fix != nil && fix.Stopped
	if stopped {
		label = fmt.Sprintf(i18n.Peek("files.autoFixStopped"), fix.Attempts, autoFixMax)
	} else if fix != nil {
		label = fmt.Sprintf(i18n.Peek("files.autoFixCount"), fix.Attempts, autoFixMax)
	}
	on := ui.NewSignal(fix != nil)
	ui.Watch(on.Get, func(v, _ bool) {
		if v == (fix != nil) {
			return
		}
		id := sess.id
		var reply map[string]any
		m.async(func() error {
			return m.do("task.autoFixCi", map[string]any{"taskId": id, "enabled": v}, &reply)
		}, func(err error) {
			if err != nil {
				kit.Toast(m.ctx, "", kit.ErrorText(err))
				m.bump(sess)
			}
		})
	})
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(24), s.Padding(0, 12, 8, 12), s.Gap(8), s.Align(s.Center)).
		Tooltip(i18n.Peek("files.autoFixHint")).
		Children(func() {
			ui.Text(label).Style(s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true), s.TextColor(func() s.Color {
				if stopped {
					return toneColor(app.Palette.Get(), toneAttention)
				}
				return app.Palette.Get().Muted
			}))
			ui.Switch(on, "").Key("checks-autofix").Label(i18n.Peek("files.autoFixOn"))
		})
}
