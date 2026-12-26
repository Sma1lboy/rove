package chat

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func (m *Model) liveStatusVisible() bool {
	if m.Status.Get() != StatusReady {
		return false
	}
	lv := m.Live.Get()
	_ = m.Entries.Get()
	s := m.current()
	if s == nil {
		return false
	}
	if lv.Live != nil {
		if lv.Live.Ask != nil {
			return false
		}
		if lv.Live.Working || lv.Live.Compacting {
			return true
		}
	}
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		if e.Role != "assistant" {
			continue
		}
		for _, t := range e.Tools.Get() {
			if t.Running {
				return true
			}
		}
		break
	}
	return false
}

func (m *Model) nowTime() time.Time {
	if m.ctx != nil {
		return m.ctx.Now()
	}
	return time.Now()
}

func compactTokens(n int) string {
	switch {
	case n < 1000:
		return fmt.Sprintf("%d", n)
	case n < 1_000_000:
		if n < 10_000 {
			return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", float64(n)/1000), "0"), ".") + "k"
		}
		return fmt.Sprintf("%.0fk", float64(n)/1000)
	case n < 1_000_000_000:
		if n < 10_000_000 {
			return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", float64(n)/1_000_000), "0"), ".") + "M"
		}
		return fmt.Sprintf("%.0fM", float64(n)/1_000_000)
	default:
		return fmt.Sprintf("%.1fB", float64(n)/1_000_000_000)
	}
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

func briefPath(text string) string {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" || strings.ContainsAny(trimmed, " \t") {
		return trimmed
	}
	if strings.Contains(trimmed, "/") {
		return filepath.Base(trimmed)
	}
	return trimmed
}

func briefCommand(command string) string {
	var line string
	for _, l := range strings.Split(command, "\n") {
		if s := strings.TrimSpace(l); s != "" {
			line = s
			break
		}
	}
	for prev := ""; prev != line; {
		prev = line
		line = regexp.MustCompile(`^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*`).ReplaceAllString(line, "")
		line = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=\S*\s+`).ReplaceAllString(line, "")
	}
	if len([]rune(line)) > 100 {
		return string([]rune(line)[:99]) + "…"
	}
	return line
}

func briefStep(name, summary string) (verb, what, line string) {
	lower := strings.ToLower(name)
	verbKey := ""
	switch {
	case lower == "edit" || lower == "write" || lower == "multiedit" || strings.Contains(lower, "edit") || strings.Contains(lower, "write") || strings.Contains(lower, "patch"):
		verbKey = "chat.stepEdit"
		what = briefPath(summary)
	case lower == "read" || strings.Contains(lower, "read"):
		verbKey = "chat.stepRead"
		what = briefPath(summary)
	case lower == "bash" || lower == "powershell" || lower == "exec" || lower == "run" || strings.Contains(lower, "bash") || strings.Contains(lower, "shell"):
		verbKey = "chat.stepRun"
		what = briefCommand(summary)
	case strings.Contains(lower, "grep") || strings.Contains(lower, "glob") || strings.Contains(lower, "search") || lower == "find":
		verbKey = "chat.stepFind"
		what = summary
	case lower == "ls" || lower == "list" || strings.Contains(lower, "list"):
		verbKey = "chat.stepList"
		what = briefPath(summary)
	case strings.Contains(lower, "web") || lower == "fetch":
		verbKey = "chat.stepWeb"
		what = summary
	case strings.Contains(lower, "todo") || strings.Contains(lower, "plan") || strings.Contains(lower, "taskcreate") || strings.Contains(lower, "taskupdate"):
		verbKey = "chat.stepPlan"
		what = summary
	case lower == "task" || lower == "agent" || lower == "spawn_agent" || strings.Contains(lower, "subagent"):
		verbKey = "chat.stepAgent"
		what = summary
	case lower == "skill":
		verbKey = "chat.stepSkill"
		what = summary
	case strings.Contains(lower, "test"):
		verbKey = "chat.stepTest"
		what = briefCommand(summary)
	case lower == "git":
		verbKey = "chat.stepGit"
		what = summary
	case strings.Contains(lower, "image") || strings.Contains(lower, "look"):
		verbKey = "chat.stepLook"
		what = briefPath(summary)
	default:
		verb = name
		what = summary
		if what != "" {
			line = verb + " " + what
		} else {
			line = verb
		}
		return verb, what, line
	}
	verb = i18n.T(verbKey)
	if what != "" {
		line = verb + " " + what
	} else {
		line = verb
	}
	return verb, what, line
}

func parseLiveTool(label string) (string, string) {
	trimmed := strings.TrimSpace(label)
	if trimmed == "" {
		return "", ""
	}
	idx := strings.IndexAny(trimmed, " \t")
	if idx < 0 {
		return trimmed, ""
	}
	return trimmed[:idx], strings.TrimSpace(trimmed[idx+1:])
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
			_, _, line := briefStep(t.Name, t.Summary)
			return line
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
				_, _, line := briefStep(t.Name, t.Summary)
				return line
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
		if live.Tool != "" {
			name, summary := parseLiveTool(live.Tool)
			_, _, line := briefStep(name, summary)
			return line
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

func (m *Model) statusTokens() string {
	lv := m.Live.Get()
	if lv.ContextUsed <= 0 {
		return ""
	}
	amount := compactTokens(lv.ContextUsed)
	if lv.ContextWindow > 0 {
		amount += "/" + compactTokens(lv.ContextWindow)
	}
	return fmt.Sprintf(i18n.T("chat.tokenCount"), amount)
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
	ui.OnCleanup(tick.Close)
	ui.Row().Key("chat-live-status").Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center),
	).Children(func() {
		dotsView(app, "chat-live-dots", func() string { return m.statusText() })
		ui.Text(func() string { return m.statusText() }).Style(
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
		ui.Show(func() bool { return m.statusTokens() != "" }, func() {
			ui.Text(func() string { return m.statusTokens() }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
		ui.Show(func() bool { return m.statusElapsed(now.Get()) != "" }, func() {
			ui.Text(func() string { return m.statusElapsed(now.Get()) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}, func() {})
	})
}
