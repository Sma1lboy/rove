package workspace

import (
	"fmt"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func attemptsOf(tasks []state.Task, taskID string) []state.Task {
	group := ""
	for _, t := range tasks {
		if t.ID == taskID {
			group = t.GroupID
		}
	}
	if group == "" {
		return nil
	}
	var out []state.Task
	for _, t := range tasks {
		if t.GroupID == group {
			out = append(out, t)
		}
	}
	if len(out) < 2 {
		return nil
	}
	slices.SortStableFunc(out, func(a, b state.Task) int {
		if c := strings.Compare(a.CreatedAt, b.CreatedAt); c != 0 {
			return c
		}
		return strings.Compare(a.Title, b.Title)
	})
	return out
}

// attemptsStrip lists the parallel attempts of one round above the session.
func (m *Model) attemptsStrip(app *state.App, taskID string) {
	round := func() []state.Task { return attemptsOf(app.Payload.Get().Tasks, taskID) }
	ui.DynamicOn(func() string {
		var sig strings.Builder
		for _, t := range round() {
			fmt.Fprintf(&sig, "%s|%s|%t;", t.ID, attemptName(t), t.Kept)
		}
		return sig.String()
	}, func(sig string) {
		if sig == "" {
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Wrap(true), s.Gap(16), s.Align(s.Center), s.Padding(4, 8)).Children(func() {
			for i, t := range ui.Untrack(round) {
				id := t.ID
				current := id == taskID
				chip := ui.Row().Style(s.Height(24), s.Gap(6), s.Align(s.Center), s.Cursor(s.CursorPointer))
				chip.Key("workspace-attempt:" + id).Role(ui.RoleButton).Label(func() string { return attemptName(t) }).
					OnClick(func() { app.Select(id) })
				chip.Children(func() {
					if m.hooks.StatusDots != nil {
						m.hooks.StatusDots(app, ui.Current(), func() (row bridge.TaskRow) { row, _ = app.Row(id); return row })
					}
					ui.Text(fmt.Sprintf("%d %s", i+1, attemptName(t))).Style(s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if current {
								return app.Palette.Get().Accent
							}
							return app.Palette.Get().Muted
						}))
					if t.Kept {
						icons.Icon("check").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
					}
				})
			}
			ui.Box().Style(s.Grow(1))
			kit.Link(app, "workspace-compare", func() string { return i18n.T("workspace.compare") }, func() { app.Page.Set("compare") })
		})
	})
}

func attemptName(t state.Task) string {
	if t.Engine != nil && t.Engine.Name != "" {
		return t.Engine.Name
	}
	return t.Name()
}
