package files

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func contentView(app *state.App, m *Model, sess *session) {
	ui.DynamicOn(func() *fileContent {
		sess.rev.Get()
		return sess.content
	}, func(c *fileContent) {
		contentPane(app, m, sess, c)
	})
}

func contentPane(app *state.App, m *Model, sess *session, c *fileContent) {
	sz := typeScale(app)
	if c != nil {
		ui.WatchFunc(func() int { sess.rev.Get(); return c.revealLine }, func(line, _ int) {
			if line > 0 && sess.content == c && m.applyReveal(sess, c) {
				m.bump(sess)
			}
		}, nil)
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(
			s.Height(30), s.Width(s.Fill), s.Padding(0, 4, 0, 4), s.Gap(2), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			base := sess.opened
			if i := strings.LastIndexByte(base, '/'); i >= 0 {
				base = base[i+1:]
			}
			ui.Row().Style(
				s.Height(26), s.Padding(0, 8), s.Gap(6), s.Align(s.Center),
				s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Menu }),
			).Children(func() {
				ui.Text(base).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.ButtonBase().
					Key("files-back").
					Role(ui.RoleButton).
					Label(func() string { return i18n.T("files.back") }).
					OnClick(func() { m.closeFile(sess) }).
					Style(s.Width(16), s.Height(16), s.Radius(4), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer)).
					Children(func() {
						fileIcon("close").Style(s.Width(10), s.Height(10), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
			})
		})
		ui.Row().Style(
			s.Height(30), s.Width(s.Fill), s.Padding(0, 8, 0, 6), s.Gap(6), s.Align(s.Center),
		).Children(func() {
			ui.Text(func() string {
				sess.rev.Get()
				return sess.opened
			}).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Show(func() bool { sess.rev.Get(); return hasWorkingDiff(sess, sess.opened) }, func() {
				neutralButton(app, func() string { return i18n.T("files.diffButton") }, "files-open-diff", func() {
					if p := sess.opened; p != "" {
						sess.scope.Set(scopeWorking)
						sess.locatePath = p
						m.bump(sess)
						m.app.RightPanel.Set("changes")
					}
				}, false)
			}, func() {})
			iconButton(app, "external", "files.menuOpenExternal", "files-external", func() {
				if p := sess.opened; p != "" {
					m.runFileOp(sess, "file.openExternal", p, i18n.Peek("files.openedExternal"))
				}
			})
		})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && len(contentModeOptions(c)) > 0
		}, func() {
			contentBar(app, m, sess, c)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && m.showEncodingPick(sess, c)
		}, func() {
			ui.Row().Style(s.Width(s.Fill), s.Padding(2, 12), s.Justify(s.End)).Children(func() {
				m.encodingPick(app, sess, c)
			})
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && c.refErr != ""
		}, func() {
			errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, c.refErr) },
				func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c != nil && c.ready && c.conflict != nil
		}, func() {
			conflictBar(app, m, sess, c)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return c == nil || (!artifactShown(c) && c.loading && !c.ready)
		}, func() {
			pendingRows(app, 6, 28, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { sess.rev.Get(); return !artifactShown(c) && !c.ready && c.errMsg != "" }, func() {
				errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, c.errMsg) },
					func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return !artifactShown(c) && c.ready && c.kind == contentError }, func() {
					errorRow(app, func() string {
						sess.rev.Get()
						if c.decodeErr {
							return i18n.T("files.imageDecode")
						}
						return couldNotRead(app, c.errMsg)
					}, func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
				}, func() {
					ui.Show(func() bool { sess.rev.Get(); return !artifactShown(c) && c.ready && c.kind == contentHint }, func() {
						ui.Show(func() bool { sess.rev.Get(); return c.hint == hintEncoding }, func() {
							m.encodingView(app, sess, c)
						}, func() {
							placeholderLine(app, func() string {
								sess.rev.Get()
								return hintText(c.hint)
							})
						})
					}, func() {
						contentDynamic(app, m, sess, c)
					})
				})
			})
		})
	})
}
