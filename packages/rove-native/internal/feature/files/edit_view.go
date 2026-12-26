package files

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func contentBar(app *state.App, m *Model, sess *session, c *fileContent) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(28), s.Padding(2, 12), s.Gap(12), s.Align(s.Center),
	).Children(func() {
		for _, opt := range contentModeOptions(c) {
			mode := opt
			hover := ui.NewSignal(false)
			label := func() string { return i18n.T(contentModeKey(c, mode)) }
			ui.ButtonBase().
				Key(fmt.Sprintf("mode:%d", mode)).
				Role(ui.RoleButton).
				Label(label).
				OnHover(hover.Set).
				OnClick(func() { m.setContentMode(sess, c, mode) }).
				Style(s.Height(22), s.Padding(0, 2), s.NoShrink(true), s.Cursor(s.CursorPointer)).
				Children(func() {
					ui.Text(label).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							sess.rev.Get()
							cur := sess.content
							if cur != nil && cur.mode == mode {
								return p.Accent.Mix(p.Ink, 0.15)
							}
							if hover.Get() {
								return p.Ink
							}
							return p.Muted
						}),
					)
				})
		}
		ui.Show(func() bool { sess.rev.Get(); return sess.content != nil && sess.content.mode == modeEdit }, func() {
			note := func() string {
				sess.rev.Get()
				if sess.content == nil {
					return ""
				}
				text, _ := saveNoteFor(sess.content)
				return text
			}
			ui.Text(note).Tooltip(note).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color {
					sess.rev.Get()
					cur := sess.content
					if cur == nil {
						return app.Palette.Get().Subtle
					}
					_, tone := saveNoteFor(cur)
					if tone == toneError {
						return errorInk(app)
					}
					if tone == toneHeld {
						p := app.Palette.Get()
						return p.Warning.Mix(p.Ink, 0.15)
					}
					return app.Palette.Get().Subtle
				}),
			)
			ui.Show(func() bool {
				sess.rev.Get()
				cur := sess.content
				return cur != nil && cur.saveErr != "" && cur.conflict == nil
			}, func() {
				miniControl(app, func() string { return i18n.T("files.retry") }, "file-save-retry", nil, func() {
					if sess.content != nil {
						m.saveContent(sess, sess.content)
					}
				})
			}, func() {})
		}, func() {
			ui.Box().Style(s.Grow(1))
		})
	})
}

func miniControl(app *state.App, label func() string, key string, tooltip func() string, onclick func()) ui.Element {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	btn := ui.ButtonBase().
		Key(key).
		Role(ui.RoleButton).
		Label(label).
		OnHover(hover.Set).
		OnClick(onclick).
		Style(
			s.Height(24), s.Padding(2, 10), s.Radius(7), s.NoShrink(true),
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.2),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Surface
				}
				return app.Palette.Get().Surface
			}),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	if tooltip != nil {
		btn.Tooltip(tooltip)
	}
	btn.Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
	return btn
}

func conflictBar(app *state.App, m *Model, sess *session, c *fileContent) ui.Element {
	sz := typeScale(app)
	cur := func() *fileContent {
		sess.rev.Get()
		if sess.content != nil && sess.content.conflict != nil {
			return sess.content
		}
		return c
	}
	return ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 12), s.Gap(6),
		s.BorderWidth(1, 0, 1, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Show(func() bool { sess.rev.Get(); return sess.content != nil && sess.content.conflict != nil }, func() {
			ui.Text(func() string {
				cf := cur().conflict
				if cf == nil {
					return ""
				}
				key := "files.edConflict"
				if cf.disk == nil {
					key = "files.edConflictGone"
				}
				msg := i18n.T(key)
				if cf.kept != "" {
					msg += " " + fmt.Sprintf(i18n.T("files.edKeptCopy"), cf.kept)
				}
				return msg
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				miniControl(app, func() string {
					if cf := cur().conflict; cf != nil && cf.disk == nil {
						return i18n.T("files.edDiscard")
					}
					return i18n.T("files.edReload")
				}, "file-conflict-reload", nil, func() {
					if sess.content != nil {
						m.conflictReload(sess, sess.content)
					}
				})
				ui.Show(func() bool {
					cf := cur().conflict
					return cf != nil && (cf.disk == nil || cf.disk.ReadOnly == "")
				}, func() {
					miniControl(app, func() string {
						if cf := cur().conflict; cf != nil && cf.disk == nil {
							return i18n.T("files.edRecreate")
						}
						return i18n.T("files.edOverwrite")
					}, "file-conflict-overwrite", nil, func() {
						if sess.content != nil {
							m.conflictOverwrite(sess, sess.content)
						}
					})
				}, func() {})
				ui.Show(func() bool {
					cf := cur().conflict
					return cf != nil && cf.disk != nil && cf.disk.ReadOnly == ""
				}, func() {
					miniControl(app, func() string { return i18n.T("files.edKeep") }, "file-conflict-keep",
						func() string { return i18n.T("files.edKeepHint") }, func() {
							if sess.content != nil {
								m.conflictKeep(sess, sess.content)
							}
						})
				}, func() {})
			})
		}, func() {})
	})
}
