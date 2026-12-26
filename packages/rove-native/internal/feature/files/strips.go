package files

import (
	"fmt"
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
	hover := ui.NewSignal(false)
	ui.Show(func() bool {
		sess.rev.Get()
		return sess.diffLoaded && !sess.diffNotRepo
	}, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(4, 8, 4, 8)).Children(func() {
			ui.ButtonBase().
				Key("files-changes-strip").
				Role(ui.RoleButton).
				Label(func() string {
					sess.rev.Get()
					return i18n.T("files.changedOpen")
				}).
				OnHover(hover.Set).
				OnClick(func() {
					if sess.query.Peek() == "" {
						app.RightPanel.Set("changes")
					}
				}).
				Style(
					s.Height(30), s.Width(s.Fill), s.Radius(6), s.Padding(0, 4), s.Gap(8),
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
					files, added, deleted := 0, 0, 0
					if sess.diffLoaded {
						files, added, deleted = stripTotals(sess)
					}
					if files == 0 || added+deleted == 0 {
						ui.Text(func() string {
							if files == 0 {
								return i18n.T("files.noChanges")
							}
							return i18n.T("files.changed")
						}).Style(
							s.FontSize(12), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						return
					}
					ui.Text(func() string { return i18n.T("files.changed") }).Style(
						s.FontSize(12), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Text(func() string {
						sess.rev.Get()
						return fmt.Sprintf("+%d", added)
					}).Style(
						s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Success }),
					)
					ui.Show(func() bool { sess.rev.Get(); return deleted > 0 }, func() {
						ui.Text(func() string {
							sess.rev.Get()
							return fmt.Sprintf("−%d", deleted)
						}).Style(
							s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
						)
					}, func() {})
				})
		})
	}, func() {})
}

func overlapStrip(app *state.App, m *Model, sess *session) {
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
					s.FontSize(12), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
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
								s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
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
					s.Padding(0, 4, 2, 4), s.FontSize(12),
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
					s.Padding(2, 4), s.FontSize(12), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
				overlapMatchRow(app, m, sess, mt, label)
			}
			if sess.overlapCount > len(sess.overlapMatches) {
				ui.Text(func() string {
					return fmt.Sprintf(i18n.T("files.overlapMore"), sess.overlapCount-len(sess.overlapMatches))
				}).Style(
					s.Padding(0, 4), s.FontSize(12),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
	})
}

func overlapMatchRow(app *state.App, m *Model, sess *session, mt overlapMatch, label string) {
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
						s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				ui.Text(name).Style(
					s.Font("monospace"), s.FontSize(12), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Text(stateText).Style(
				s.FontSize(12), s.NoShrink(true), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if mt.Here.Status == "U" || mt.There.Status == "U" {
						return app.Palette.Get().Error
					}
					return app.Palette.Get().Muted
				}),
			)
		})
}
