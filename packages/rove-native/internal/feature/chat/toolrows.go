package chat

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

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

func toolTail(m *Model, e *Entry) int {
	lv := m.Live.Get()
	if lv.Live == nil || !lv.Live.Working {
		return 0
	}
	s := m.current()
	if s == nil {
		return 0
	}
	lastUser := -1
	for _, b := range s.baseEntries {
		if b.Role == "user" {
			lastUser = b.Index
		}
	}
	if lastUser < 0 || e.Index > lastUser {
		return 3
	}
	return 0
}

func renderToolItem(app *state.App, m *Model, t Tool) {
	data := feature.ToolData{
		CallID:   t.CallID,
		Name:     t.Name,
		Summary:  t.Summary,
		Input:    t.Input,
		Output:   t.Output,
		Failed:   t.Failed,
		Declined: t.Declined,
		Running:  t.Running,
		At:       t.At,
	}
	if m.registry != nil {
		if renderer, ok := m.registry.Tool(t.Name); ok {
			renderer.View(app, data)
			return
		}
	}
	toolRow(app, data)
}

func toolsSection(app *state.App, m *Model, e *Entry) {
	ui.DynamicOn(func() string {
		return toolsSignature(e.Tools.Get()) + "|" + strconv.Itoa(toolTail(m, e))
	}, func(string) {
		tools := e.Tools.Peek()
		if len(tools) == 0 {
			return
		}
		folded := foldedSteps(len(tools), toolTail(m, e))
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			if folded > 0 {
				toolsFold(app, m, e, tools[:folded], folded < len(tools))
			}
			for _, t := range tools[folded:] {
				renderToolItem(app, m, t)
			}
		})
	})
}

func toolsFold(app *state.App, m *Model, e *Entry, tools []Tool, earlier bool) {
	open := ui.NewSignal(false)
	ui.Column().Style(s.Width(s.Fill), s.Gap(0)).Children(func() {
		toolsFoldBody(app, m, e, tools, earlier, open)
	})
}

func toolsFoldBody(app *state.App, m *Model, e *Entry, tools []Tool, earlier bool, open *ui.Signal[bool]) {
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
	co := ui.CollapsibleBase(open)
	co.Trigger.Key("chat-tools:"+e.Key).Label(label).Style(
		s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center), s.Padding(0),
		s.MarginTop(4),
	).Children(func() {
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
		ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text(summary).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if bad > 0 {
				ui.Text(fmt.Sprintf(i18n.T("chat.toolsFailed"), bad)).Style(
					s.Font("monospace"), s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}
		})
	})
	co.Panel(func(panel ui.Element) {
		panel.Style(s.Width(s.Fill), s.Padding(0, 0, 4, 24), s.Gap(2))
		for _, t := range tools {
			renderToolItem(app, m, t)
		}
	})
}

func toolRow(app *state.App, t feature.ToolData) {
	ui.Row().Key("tool-row:"+t.CallID).Style(s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center)).Children(func() {
		if t.Running {
			dotsView(app, "tool-dots:"+t.CallID, func() string { return t.Name })
		} else {
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(999),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					switch {
					case t.Failed:
						return p.Error
					case t.Declined:
						return p.Subtle
					default:
						return p.Muted
					}
				}),
			)
		}
		ui.Text(t.Name).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if t.Summary != "" {
			ui.Text(t.Summary).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		if t.Failed {
			ui.Text(func() string { return i18n.T("chat.failed") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		} else if t.Declined {
			ui.Text(func() string { return i18n.T("chat.declined") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}
