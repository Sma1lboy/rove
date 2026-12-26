package files

import (
	"fmt"
	"rove-native/internal/theme"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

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
		t, ok := m.currentTask(sess.id)
		added, deleted := 0, 0
		if ok && t.Changes != nil {
			if t.Changes.Added != nil {
				added = *t.Changes.Added
			}
			if t.Changes.Deleted != nil {
				deleted = *t.Changes.Deleted
			}
		}
		files, fa, fd := 0, 0, 0
		if sess.diffLoaded {
			files, fa, fd = stripTotals(sess)
		}
		return fmt.Sprintf("%v|%d|%d|%d|%d|%d|%d", ok, added, deleted, files, fa, fd, sess.rev.Get())
	}, func(_ string) {
		task, taskOK := m.currentTask(sess.id)
		added, deleted := 0, 0
		unreadable := false
		if taskOK && task.Changes != nil {
			unreadable = task.Changes.Unreadable
			if task.Changes.Added != nil {
				added = *task.Changes.Added
			}
			if task.Changes.Deleted != nil {
				deleted = *task.Changes.Deleted
			}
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
						msg := i18n.Peek("files.noChanges")
						if !unreadable && sess.diffLoaded {
							msg = i18n.Peek("files.changed")
						}
						ui.Text(msg).Style(
							s.FontSize(sz.Meta), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						if !unreadable && sess.diffLoaded && sess.doc.hash != "" {
							return
						}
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
							s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
						)
					}
				})
			prActionButtons(app, m, sess)
		})
	})
}

func prActionButtons(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		ts := app.Tasks.Get()
		n := 0
		if t, ok := m.currentTask(sess.id); ok {
			n = len(prActionsFor(t))
		}
		return fmt.Sprintf("%d|%d|%d", sess.rev.Get(), n, len(ts))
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

func overlapStrip(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		return fmt.Sprintf("%d|%d|%d|%d|%d|%v", sess.rev.Get(), sess.overlapPeers, sess.overlapOffset, sess.overlapCount, len(sess.overlapMatches), sess.overlapBusy)
	}, func(_ string) {
		if sess.overlapPeers == 0 {
			return
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(4, 8, 4, 8),
			s.BorderWidth(1, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Height(24), s.Align(s.Center), s.Gap(4)).Children(func() {
				title := "files.overlapCheckSessions"
				if sess.overlapCount > 0 {
					title = "files.overlapSame"
				}
				ui.Text(func() string { return i18n.T(title) }).Tooltip(func() string { return i18n.T("files.overlapHint") }).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if sess.overlapPeers > overlapPage {
					start := sess.overlapOffset + 1
					end := sess.overlapOffset + overlapPage
					if end > sess.overlapPeers {
						end = sess.overlapPeers
					}
					next := fmt.Sprintf("%d–%d / %d", start, end, sess.overlapPeers)
					hover := ui.NewSignal(false)
					ui.ButtonBase().
						Key("overlap-next").
						Role(ui.RoleButton).
						Label(next).
						OnHover(hover.Set).
						OnClick(func() { m.pageOverlap(sess) }).
						Style(
							s.Height(22), s.Padding(0, 4), s.Radius(6), s.Gap(4), s.Align(s.Center),
							s.Cursor(s.CursorPointer),
							s.Background(func() s.Color {
								if hover.Get() {
									return app.Palette.Get().Hover
								}
								return s.Transparent
							}),
						).
						Children(func() {
							ui.Text(next).Style(
								s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							fileIcon("chevron-down").Style(
								s.Width(10), s.Height(10), s.Rotate(-90),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						})
				}
				iconButton(app, "refresh", "files.overlapRecheck", "overlap-refresh", func() { m.refreshOverlap(sess) })
			})
			if sess.overlapFailed > 0 {
				ui.Text(func() string { return fmt.Sprintf(i18n.T("files.overlapUnavailable"), sess.overlapFailed) }).Style(
					s.Padding(0, 4, 2, 4), s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
			for _, mt := range sess.overlapMatches {
				mt := mt
				label := mt.Task.Name()
				if label == "" {
					label = mt.Task.Branch
				}
				if label == "" {
					label = mt.Task.ID
				}
				ui.Text(label).Tooltip(label).Style(
					s.Padding(2, 4), s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
				overlapMatchRow(app, m, sess, mt, label)
			}
			if sess.overlapCount > len(sess.overlapMatches) {
				ui.Text(func() string {
					return fmt.Sprintf(i18n.T("files.overlapMore"), sess.overlapCount-len(sess.overlapMatches))
				}).Style(
					s.Padding(0, 4), s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
	})
}

func overlapMatchRow(app *state.App, m *Model, sess *session, mt overlapMatch, label string) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	idx := strings.LastIndexByte(mt.Here.Path, '/') + 1
	dir, name := mt.Here.Path[:idx], mt.Here.Path[idx:]
	local := overlapState(mt.Here)
	other := overlapState(mt.There)
	stateText := local
	if local != other {
		stateText = local + " → " + other
	}
	ui.ButtonBase().
		Key("overlap:"+mt.Here.Path+":"+mt.Task.ID).
		Role(ui.RoleButton).
		Label(fmt.Sprintf("%s (%s) → %s (%s)", mt.Here.Path, local, label, other)).
		OnHover(hover.Set).
		OnClick(func() { m.openOverlap(sess, mt) }).
		Style(
			s.Height(24), s.Width(s.Fill), s.Radius(6), s.Padding(0, 4), s.Gap(8),
			s.Align(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).
		Children(func() {
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Align(s.Center)).Children(func() {
				if dir != "" {
					ui.Text(dir).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				ui.Text(name).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Text(stateText).Style(
				s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if mt.Here.Status == "U" || mt.There.Status == "U" {
						return app.Palette.Get().Error
					}
					return app.Palette.Get().Muted
				}),
			)
		})
}
