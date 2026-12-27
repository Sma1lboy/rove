package chat

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/toolbrief"
)

func (m *Model) liveStatusVisible() bool {
	if st := m.Status.Get(); st == StatusLoading || st == StatusError || m.Past.Get() {
		return false
	}
	lv := m.Live.Get()
	_ = m.Entries.Get()
	s := m.current()
	if s == nil {
		return false
	}
	if lv.Live != nil {
		// Compacting has its own row in the thread.
		return lv.Live.Ask == nil && lv.Live.Working && !lv.Live.Compacting
	}
	return s.screen.view != nil && s.screen.view.Get().Working
}

func (m *Model) nowTime() time.Time {
	if m.ctx != nil {
		return m.ctx.Now()
	}
	return time.Now()
}

func runFor(d time.Duration) string {
	secs := int(d / time.Second)
	if secs < 1 {
		secs = 1
	}
	if secs < 60 {
		return fmt.Sprintf("%ds", secs)
	}
	return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
}

// labelTool reads the screen's one-line name for a tool call back into a call.
func labelTool(label string) (name, summary string, input json.RawMessage) {
	name = label
	rest := ""
	if parts := toolLabel.FindStringSubmatch(label); parts != nil {
		name, rest = parts[1], parts[2]
	}
	field, value := "", rest
	switch strings.ToLower(name) {
	case "bash":
		field = "command"
	case "edit", "write", "multiedit", "read":
		field = "file_path"
		value, _, _ = strings.Cut(rest, ", ")
	case "websearch":
		field = "query"
	default:
		if rest != "" {
			return label, "", nil
		}
		return name, "", nil
	}
	input, _ = json.Marshal(map[string]string{field: value})
	return name, rest, input
}

var toolLabel = regexp.MustCompile(`^(\w+)\s+([\s\S]+)$`)

func stepLine(t Tool, running bool) string {
	return toolbrief.Step(t.Name, t.CallID, t.Input, running).Line
}

func (m *Model) lastToolLine(s *session) string {
	if s == nil {
		return ""
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		for j := len(e.Tools.Peek()) - 1; j >= 0; j-- {
			t := e.Tools.Peek()[j]
			if t.Running {
				continue
			}
			return stepLine(t, false)
		}
	}
	return ""
}

func (m *Model) runningToolLine(s *session) string {
	if s == nil {
		return ""
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		for j := len(e.Tools.Peek()) - 1; j >= 0; j-- {
			t := e.Tools.Peek()[j]
			if t.Running {
				return stepLine(t, true)
			}
		}
	}
	return ""
}

func (m *Model) statusText() string {
	s := m.current()
	lv := m.Live.Get()
	if live := lv.Live; live != nil {
		if live.Compacting {
			return i18n.T("chat.compacting")
		}
		if line := m.runningToolLine(s); line != "" {
			return line
		}
		if live.Tool != "" {
			name, _, input := labelTool(live.Tool)
			return stepLine(Tool{Name: name, Input: input, CallID: live.ToolID}, true)
		}
		if live.Text != "" || live.Typing || (live.Progress != nil && live.Progress.Phase == "writing") {
			return i18n.T("chat.turnWriting")
		}
		nowText := i18n.T("chat.turnPreparing")
		if live.Progress != nil && live.Progress.Phase == "thinking" {
			nowText = i18n.T("chat.turnThinking")
		}
		if last := m.lastToolLine(s); last != "" {
			return fmt.Sprintf(i18n.T("chat.turnAfter"), nowText, last)
		}
		return nowText
	}
	if line := m.runningToolLine(s); line != "" {
		return line
	}
	if s != nil {
		for i := len(s.baseEntries) - 1; i >= 0; i-- {
			e := s.baseEntries[i]
			if e.Role == "assistant" {
				if !e.Done.Peek() && e.Text.Peek() != "" {
					return i18n.T("chat.turnWriting")
				}
				break
			}
		}
	}
	return i18n.T("chat.turnPreparing")
}

func (m *Model) statusPlan() string {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Progress == nil || lv.Live.Progress.Plan == nil {
		return ""
	}
	plan := lv.Live.Progress.Plan
	return fmt.Sprintf(i18n.T("chat.turnPlan"), plan.Done, plan.Total)
}

func (m *Model) statusStarted(s *session, now time.Time) time.Time {
	lv := m.Live.Get()
	if lv.Live != nil && lv.Live.Progress != nil && lv.Live.Progress.StartedAt > 0 {
		return time.UnixMilli(lv.Live.Progress.StartedAt)
	}
	if s == nil {
		return time.Time{}
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		if e.Role == "user" {
			ts, err := time.Parse(time.RFC3339Nano, e.Timestamp)
			if err != nil {
				ts, err = time.Parse(time.RFC3339, e.Timestamp)
			}
			if err == nil {
				return ts
			}
		}
	}
	return time.Time{}
}

func (m *Model) statusElapsed(now time.Time) string {
	s := m.current()
	started := m.statusStarted(s, now)
	if started.IsZero() {
		return ""
	}
	if now.Before(started) {
		return runFor(0)
	}
	return runFor(now.Sub(started))
}

func (m *Model) statusQuiet(now time.Time) string {
	lv := m.Live.Get()
	if lv.Live == nil || lv.Live.Progress == nil || lv.Live.Progress.MovedAt <= 0 {
		return ""
	}
	still := now.Sub(time.UnixMilli(lv.Live.Progress.MovedAt))
	if still < 60*time.Second {
		return ""
	}
	return fmt.Sprintf(i18n.T("chat.turnQuiet"), runFor(still))
}

func liveStatusRow(app *state.App, m *Model) {
	now := ui.NewSignal(m.nowTime())
	tick := startUITicker(time.Second, func() { now.Set(m.nowTime()) })
	label := func() string {
		_ = m.Live.Get()
		_ = m.Entries.Get()
		// The running step is already on screen right above.
		if s := m.current(); s != nil && (s.liveToolEntry != nil || m.runningToolLine(s) != "") {
			return i18n.T("chat.stepAbove")
		}
		return m.statusText()
	}
	ui.OnCleanup(tick.Close)
	ui.Row().Key("chat-live-status").Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center),
	).Children(func() {
		dotsView(app, "chat-live-dots", label)
		ui.Text(label).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Show(func() bool { return m.statusQuiet(now.Get()) != "" }, func() {
			ui.Text(func() string { return m.statusQuiet(now.Get()) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusPlan() != "" }, func() {
			ui.Text(func() string { return m.statusPlan() }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusElapsed(now.Get()) != "" }, func() {
			ui.Text(func() string { return m.statusElapsed(now.Get()) }).Tooltip(func() string {
				return fmt.Sprintf(i18n.T("chat.turnRan"), m.statusElapsed(now.Get()))
			}).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
	})
}
