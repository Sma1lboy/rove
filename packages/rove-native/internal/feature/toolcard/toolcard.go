package toolcard

import (
	"encoding/json"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func Register(r *feature.Registry) {
	r.AddTool(feature.ToolRenderer{Name: "Bash", View: BashView})
}

func BashView(app *state.App, t feature.ToolData) {
	command := bashCommand(t)
	ui.Column().Key("tool:"+t.CallID).Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Text("$").Style(
				s.Font("monospace"), s.FontSize(12),
				s.TextColor(func() s.Color {
					if t.Failed {
						return app.Palette.Get().Error
					}
					return app.Palette.Get().Subtle
				}),
			)
			ui.Text(command).Style(
				s.Font("monospace"), s.FontSize(12), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if t.Running {
				ui.Text(func() string { return i18n.T("toolcard.running") }).Style(
					s.FontSize(12),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			} else if t.Declined {
				ui.Text(func() string { return i18n.T("toolcard.declined") }).Style(
					s.FontSize(12),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		if output := strings.TrimSpace(t.Output); output != "" {
			ui.Box().Style(
				s.Width(s.Fill), s.Padding(8, 10), s.Radius(8),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					return p.Inset.Mix(p.Paper, 0.4)
				}),
			).Children(func() {
				ui.Text(clipLines(output, 12)).Selectable().Style(
					s.Font("monospace"), s.FontSize(12), s.LineHeight(1.4),
					s.TextColor(func() s.Color {
						if t.Failed {
							return app.Palette.Get().Error
						}
						return app.Palette.Get().Muted
					}),
				)
			})
		}
	})
}

func bashCommand(t feature.ToolData) string {
	if len(t.Input) > 0 {
		var input map[string]any
		if json.Unmarshal(t.Input, &input) == nil {
			for _, key := range []string{"command", "cmd"} {
				if value, ok := input[key].(string); ok && strings.TrimSpace(value) != "" {
					return value
				}
			}
		}
	}
	if t.Summary != "" {
		return t.Summary
	}
	return t.Name
}

func clipLines(text string, max int) string {
	lines := strings.Split(text, "\n")
	if len(lines) <= max {
		return text
	}
	return strings.Join(lines[:max], "\n") + "\n…"
}
