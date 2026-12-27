package chat

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/toolbrief"
)

// shownSteps is how many of a running turn's steps stay out of the fold.
const shownSteps = 3

// foldOpen keeps a fold open across the rebuilds a streaming turn causes. UI thread only.
var foldOpen = map[string]*ui.Signal[bool]{}

func toolsSignature(tools []Tool) string {
	var b strings.Builder
	for _, t := range tools {
		fmt.Fprintf(&b, "%s|%s|%s|%t|%t|%t|%d;", t.CallID, t.Name, t.Summary, t.Running, t.Failed, t.Declined, len(t.Output))
	}
	return b.String()
}

func foldedSteps(count, tail int) int {
	if count < 2 {
		return 0
	}
	if tail == 0 {
		return count
	}
	if count-tail > 1 {
		return count - tail
	}
	return 0
}

// toolTail is how many of e's steps are among the running turn's last few.
func toolTail(m *Model, e *Entry) int {
	lv := m.Live.Peek()
	s := m.current()
	if s == nil || lv.Live == nil || lv.Live.Ask != nil || !(lv.Live.Working || lv.Live.Compacting) {
		return 0
	}
	left := shownSteps
	for i := len(s.baseEntries) - 1; i >= 0 && left > 0; i-- {
		b := s.baseEntries[i]
		if b.Role != "assistant" && b.Marker != "compaction" {
			break
		}
		if b == e {
			return left
		}
		left -= len(b.Tools.Peek())
	}
	return 0
}

// turnLive is whether a call with no result can still be running.
func turnLive(app *state.App, m *Model) (bool, *bridge.LiveState) {
	if live := m.Live.Peek().Live; live != nil {
		return live.Working || live.Compacting || live.Ask != nil, live
	}
	if cur := m.current(); cur != nil && cur.screen.view != nil {
		if v := cur.screen.view.Peek(); v.key != "" {
			return v.live(), nil
		}
	}
	for _, t := range app.Tasks.Peek() {
		if t.ID == m.taskID {
			return t.RowStatus != nil && (t.RowStatus.Kind == "running" || t.RowStatus.Kind == "needs-input"), nil
		}
	}
	return false, nil
}

func isCodex(app *state.App, m *Model) bool {
	for _, t := range app.Tasks.Peek() {
		if t.ID == m.taskID {
			return t.Engine != nil && t.Engine.Protocol == "codex"
		}
	}
	return false
}

// answeredTool is a question or a bot writing its purpose: it stays out of the fold.
func answeredTool(t Tool) bool {
	if len(toolbrief.Questions(t.Input)) > 0 || !t.Failed && strings.Contains(t.Output, `"="`) {
		return true
	}
	if t.Output == "" || t.Failed {
		return false
	}
	_, _, full, ok := toolbrief.OwnFile(t.Name, t.CallID, t.Input, false, false)
	return ok && full != ""
}

func renderToolItem(app *state.App, m *Model, t Tool, plain bool) {
	live, state := turnLive(app, m)
	data := feature.ToolData{
		CallID:   t.CallID,
		Name:     t.Name,
		Summary:  t.Summary,
		Input:    t.Input,
		Output:   t.Output,
		Failed:   t.Failed,
		Declined: t.Declined,
		Running:  live && t.EndedAt == "" && t.Output == "" && !t.Failed && !t.Declined,
		At:       t.At,
		Plain:    plain,
		Codex:    isCodex(app, m),
	}
	if data.Running && state != nil {
		data.Waiting = state.Ask != nil && state.Ask.ID == t.CallID
		if state.ToolID == "" || state.ToolID == t.CallID {
			data.Output = state.Output
		}
	}
	if m.registry != nil {
		if renderer, ok := m.registry.Tool(t.Name); ok {
			renderer.View(app, data)
		}
	}
}

func toolsSection(app *state.App, m *Model, e *Entry) {
	ui.DynamicOn(func() string {
		// The helpers below peek, so subscribe here.
		_, _ = m.Live.Get(), app.Tasks.Get()
		if cur := m.current(); cur != nil && cur.screen.view != nil {
			cur.screen.view.Get()
		}
		key := toolsSignature(e.Tools.Get()) + "|" + strconv.Itoa(toolTail(m, e))
		live, state := turnLive(app, m)
		key += "|" + strconv.FormatBool(live)
		if state != nil {
			key += "|" + state.ToolID + "|" + strconv.Itoa(len(state.Output))
			if state.Ask != nil {
				key += "|" + state.Ask.ID
			}
		}
		return key
	}, func(string) {
		tools := e.Tools.Peek()
		if len(tools) == 0 {
			return
		}
		var steps, answered []Tool
		for _, t := range tools {
			if answeredTool(t) {
				answered = append(answered, t)
			} else {
				steps = append(steps, t)
			}
		}
		tail := toolTail(m, e)
		folded := foldedSteps(len(steps), tail)
		top := float32(0)
		if e.Text.Peek() != "" {
			top = 4
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.PaddingTop(top)).Children(func() {
			if folded > 0 {
				toolsFold(app, m, e, steps[:folded], folded < len(steps))
			}
			for _, t := range steps[folded:] {
				renderToolItem(app, m, t, tail > 0)
			}
			for _, t := range answered {
				renderToolItem(app, m, t, false)
			}
		})
	})
}

func toolsFold(app *state.App, m *Model, e *Entry, tools []Tool, earlier bool) {
	open := foldOpen[e.Key]
	if open == nil {
		open = ui.NewSignal(false)
		foldOpen[e.Key] = open
	}
	ui.Watch(open.Get, func(v, prev bool) {
		if v != prev && app.HoldPlace != nil {
			app.HoldPlace()
		}
	})
	bad := 0
	for _, t := range tools {
		if t.Failed && !t.Declined {
			bad++
		}
	}
	summary := func() string {
		if earlier {
			return fmt.Sprintf(i18n.T("chat.toolsEarlier"), len(tools))
		}
		return fmt.Sprintf(i18n.T("chat.toolsCount"), len(tools))
	}
	label := func() string {
		if bad > 0 {
			return summary() + " " + fmt.Sprintf(i18n.T("chat.toolsFailed"), bad)
		}
		return summary()
	}
	hovered := ui.NewSignal(false)
	color := func() s.Color {
		if hovered.Get() {
			return app.Palette.Get().Ink
		}
		return app.Palette.Get().Subtle
	}
	ui.Column().Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
		co := ui.CollapsibleBase(open)
		co.Trigger.Key("chat-tools:"+e.Key).Label(label).OnHover(hovered.Set).Style(
			s.MinHeight(28), s.Gap(8), s.Align(s.Center), s.Margin(0, -8), s.Padding(0, 8), s.Radius(8),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Children(func() {
			ui.Row().Style(s.Width(16), s.NoShrink(true), s.Justify(s.Center)).Children(func() {
				icons.Icon("chevron-right").Style(
					s.Width(13), s.Height(13), s.TextColor(color),
					s.Dynamic(func() s.Attr {
						if open.Get() {
							return s.Rotate(90)
						}
						return s.Attr{}
					}),
				)
			})
			ui.Text(summary).Style(s.Font("monospace"), s.FontSize(metaSize(app)), s.TextColor(color))
			if bad > 0 {
				ui.Text(func() string { return fmt.Sprintf(i18n.T("chat.toolsFailed"), bad) }).Style(
					s.Font("monospace"), s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}
		})
		co.Panel(func(panel ui.Element) {
			panel.Style(s.Width(s.Fill), s.Padding(0, 0, 0, 24), s.Gap(2))
			for _, t := range tools {
				renderToolItem(app, m, t, false)
			}
		})
	})
}
