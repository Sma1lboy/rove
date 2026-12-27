package routines

import (
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func (m *Model) previewFor(schedule string) PreviewReply {
	p := m.Preview.Peek()
	if p.TimeZone != "" && strings.Join(splitFields(schedule), " ") == strings.Join(splitFields(m.FormSchedule.Peek()), " ") {
		return p
	}
	return PreviewReply{}
}

func runRow(app *state.App, m *Model, run Run, now time.Time) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(4, 0)).Children(func() {
		line := ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center))
		if run.TaskID != "" {
			line.Style(s.Cursor(s.CursorPointer)).Key("routines-run-open:" + run.ID).Role(ui.RoleButton).
				Label(func() string { return i18n.T("routines.openRun") }).Focusable().
				OnClick(func() { m.OpenRun(run.TaskID, run.TabID) })
		}
		line.Children(func() {
			routineDots(app, RoutineLook(run.Status, true))
			ui.Text(func() string { return i18n.T("routines.status." + run.Status) }).Style(
				s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(fmt.Sprintf("#%d", run.RunNumber)).Style(
				s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			if run.Trigger != "" {
				srcKey := "routines.source" + strings.ToUpper(run.Trigger[:1]) + run.Trigger[1:]
				ui.Text(func() string { return i18n.T(srcKey) }).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			}
			ui.Text(whenText(now, run.At)).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
		if run.Blocked != nil && run.Blocked.Reason != "" {
			reasonKey := "routines.blocked." + run.Blocked.Reason
			reason := i18n.Peek(reasonKey)
			if strings.HasPrefix(reason, "routines.") {
				reason = run.Blocked.Reason
			}
			ui.Text(fill("routines.blockedRun", "reason", reason)).Style(
				s.FontSize(kit.Type(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
		}
		if run.Error != "" {
			summary, _ := runErrorText(run.Error)
			ui.Text(summary).Style(s.FontSize(kit.Type(app).Meta), s.Wrap(true), s.Padding(0, 0, 0, 21), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		}
		if run.PrecheckResult != nil {
			precheckDetail(app, run.PrecheckResult)
		}
	})
}

func precheckDetail(app *state.App, result *PrecheckResult) {
	exit := i18n.Peek("routines.precheckTimedOut")
	if !result.TimedOut {
		code := "?"
		if result.ExitCode != nil {
			code = fmt.Sprint(*result.ExitCode)
		}
		exit = fill("routines.precheckExited", "code", code)
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(6, 0)).Children(func() {
		ui.Text(fill("routines.precheckDetail", "exit", exit, "duration", fmt.Sprintf("%.0f", result.DurationMs))).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		streams := []struct{ label, text string }{
			{"routines.precheckStdout", result.Stdout},
			{"routines.precheckStderr", result.Stderr},
		}
		any := false
		for _, st := range streams {
			if strings.TrimSpace(st.text) == "" {
				continue
			}
			any = true
			lines := strings.Split(strings.TrimRight(st.text, " \n\t\r"), "\n")
			if len(lines) > 10 {
				lines = lines[len(lines)-10:]
			}
			streamText := ui.Text(i18n.Peek(st.label) + ": " + strings.Join(lines, "\n")).Selectable()
			streamText.Style(
				s.FontSize(kit.Type(app).Meta), s.Font(theme.MonoFont), s.Wrap(true),
				s.Padding(6, 8), s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		if !any {
			emptyNote(app, i18n.Peek("routines.precheckNoOutput"))
		}
	})
}
