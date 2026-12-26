package files

import (
	"fmt"
	"rove-native/internal/theme"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func stripTotals(s *session) (int, int, int) {
	added, deleted := 0, 0
	for _, r := range s.diffRows {
		if r.Added != nil {
			added += *r.Added
		}
		if r.Deleted != nil {
			deleted += *r.Deleted
		}
	}
	return len(s.diffRows), added, deleted
}

func filesChangesStrip(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	ui.DynamicOn(func() string {
		app.Payload.Get()
		t, ok := m.stateTask(sess.id)
		added, deleted := 0, 0
		if ok && t.Changes != nil {
			added, deleted = t.Changes.Added, t.Changes.Deleted
		}
		files, fa, fd := 0, 0, 0
		if sess.diffLoaded {
			files, fa, fd = stripTotals(sess)
		}
		return fmt.Sprintf("%v|%d|%d|%d|%d|%d|%d", ok, added, deleted, files, fa, fd, sess.rev.Get())
	}, func(_ string) {
		task, taskOK := m.stateTask(sess.id)
		added, deleted := 0, 0
		unreadable := false
		if taskOK && task.Changes != nil {
			unreadable = task.Changes.Unreadable
			added, deleted = task.Changes.Added, task.Changes.Deleted
		}
		if !taskOK && !sess.diffLoaded {
			return
		}
		if !taskOK && sess.diffLoaded {
			_, added, deleted = stripTotals(sess)
		}
		ui.Row().Style(s.Width(s.Fill), s.Padding(4, 2, 4, 4), s.Gap(4), s.Align(s.Center)).Children(func() {
			ui.ButtonBase().
				Key("files-changes-strip").
				Role(ui.RoleButton).
				Label(func() string { return i18n.Peek("files.changedOpen") }).
				OnHover(hover.Set).
				OnClick(func() {
					if sess.query.Peek() == "" {
						app.RightPanel.Set("changes")
					}
				}).
				Style(
					s.Height(30), s.Grow(1), s.MinWidth(0), s.Radius(6), s.Padding(0, 4), s.Gap(8),
					s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if hover.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).
				Children(func() {
					fileIcon("file-diff").Style(
						s.Width(16), s.Height(16), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					if unreadable || added+deleted == 0 {
						ui.Text(i18n.Peek("files.noChanges")).Style(
							s.FontSize(sz.Meta), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						return
					}
					ui.Text(func() string { return i18n.Peek("files.changed") }).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					if added > 0 {
						ui.Text(fmt.Sprintf("+%d", added)).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Success }),
						)
					}
					if deleted > 0 {
						ui.Text(fmt.Sprintf("−%d", deleted)).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
							s.TextColor(func() s.Color { return toneColor(app.Palette.Get(), toneAttention) }),
						)
					}
				})
			prActionButtons(app, m, sess)
		})
		prWaitLine(app, m, sess)
	})
}

func prActionButtons(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		app.Tasks.Get()
		kinds := ""
		if t, ok := m.currentTask(sess.id); ok {
			for _, a := range prActionsFor(t) {
				kinds += a.kind + a.label + ","
			}
			if t.PR != nil {
				kinds += t.PR.HeadSha
			}
		}
		return fmt.Sprintf("%d|%s", sess.rev.Get(), kinds)
	}, func(_ string) {
		task, ok := m.currentTask(sess.id)
		if !ok {
			return
		}
		for _, act := range prActionsFor(task) {
			act := act
			if act.kind == "commit" || act.kind == "createPR" {
				iconName := "git-commit"
				if act.kind == "createPR" {
					iconName = "git-pull-request"
				}
				iconButton(app, iconName, "files.strip"+map[string]string{"commit": "Commit", "createPR": "Create"}[act.kind], "pr-action:"+act.kind, func() {
					m.runPrAction(sess, task, act.kind)
				})
				continue
			}
			ui.ButtonBase().
				Key("pr-action:" + act.kind).
				Role(ui.RoleButton).
				Label(act.label).
				OnClick(func() { m.runPrAction(sess, task, act.kind) }).
				Style(append(controlButtonAttrs(app, 8), s.Height(24), s.NoShrink(true))...).
				Children(func() {
					ui.Text(act.label).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
		}
	})
}

func prWaitLine(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		app.Tasks.Get()
		t, ok := m.currentTask(sess.id)
		if !ok || prWait(t) == "" {
			return ""
		}
		return prWait(t) + "|" + t.PR.BaseRef + "|" + t.PR.URL + "|" + i18n.T("files.wait.open")
	}, func(string) {
		task, ok := m.currentTask(sess.id)
		if !ok {
			return
		}
		wait := prWait(task)
		if wait == "" {
			return
		}
		base, url := task.PR.BaseRef, task.PR.URL
		if base == "" {
			base = "?"
		}
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8, 4, 8), s.Gap(6), s.Wrap(true), s.Align(s.Center)).Children(func() {
			ui.Text(strings.ReplaceAll(i18n.Peek("files.wait."+wait), "{base}", base)).Key("pr-wait").Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			switch wait {
			case "stale", "draft", "review", "noChecks", "unstable", "blocked":
			default:
				return
			}
			if url == "" {
				return
			}
			ui.ButtonBase().Key("pr-open").Role(ui.RoleLink).Label(i18n.Peek("files.wait.open")).
				OnClick(func() {
					if err := desktop.OpenURL(url); err != nil {
						m.setFileNotice(sess, errorText(err), true)
					}
				}).
				Style(s.Cursor(s.CursorPointer)).
				Children(func() {
					ui.Text(i18n.Peek("files.wait.open")).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
					)
				})
		})
	})
}
