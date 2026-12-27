package files

import (
	"fmt"
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func contentBar(app *state.App, m *Model, sess *session, c *fileContent) ui.Element {
	sz := kit.Type(app)
	return ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(28), s.Padding(2, 12), s.Gap(12), s.Align(s.Center),
	).Children(func() {
		ui.DynamicOn(func() string {
			sess.rev.Get()
			if sess.content == nil {
				return ""
			}
			return strconv.Itoa(sess.content.mode)
		}, func(mode string) {
			var picks []kit.Pick
			for _, opt := range contentModeOptions(c) {
				picks = append(picks, kit.Pick{Value: strconv.Itoa(opt), Label: func() string { return i18n.T(contentModeKey(c, opt)) }})
			}
			kit.Segmented(app, "mode", mode, picks, func(v string) {
				if n, err := strconv.Atoi(v); err == nil {
					m.setContentMode(sess, c, n)
					m.keepMode(m.fileDraftKey(sess, c), n)
				}
			})
		})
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
				kit.Button(app, kit.ButtonProps{Key: "file-save-retry", Label: func() string { return i18n.T("kit.retry") }, Height: 24, OnClick: func() {
					if sess.content != nil {
						m.saveContent(sess, sess.content)
					}
				}})
			}, func() {})
		}, func() {
			ui.Box().Style(s.Grow(1))
		})
	})
}

func conflictBar(app *state.App, m *Model, sess *session, c *fileContent) ui.Element {
	sz := kit.Type(app)
	shell := compareShell(app, c)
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
				ui.Show(func() bool {
					cf := cur().conflict
					return cf != nil && cf.disk != nil && cf.disk.ReadOnly == ""
				}, func() {
					kit.Button(app, kit.ButtonProps{Key: "file-conflict-compare", Label: func() string { return i18n.T("editor.compare") }, Height: 24, OnClick: func() {
						if sess.content != nil {
							sess.content.openCompare()
						}
					}})
				}, func() {})
				kit.Button(app, kit.ButtonProps{Key: "file-conflict-reload", Label: func() string {
					if cf := cur().conflict; cf != nil && cf.disk == nil {
						return i18n.T("files.edDiscard")
					}
					return i18n.T("files.edReload")
				}, Height: 24, OnClick: func() {
					if sess.content != nil {
						m.reloadWithUndo(sess, sess.content)
					}
				}})
				ui.Show(func() bool {
					cf := cur().conflict
					return cf != nil && (cf.disk == nil || cf.disk.ReadOnly == "")
				}, func() {
					kit.Button(app, kit.ButtonProps{Key: "file-conflict-overwrite", Label: func() string {
						if cf := cur().conflict; cf != nil && cf.disk == nil {
							return i18n.T("files.edRecreate")
						}
						return i18n.T("files.edOverwrite")
					}, Height: 24, OnClick: func() {
						if sess.content != nil {
							m.conflictOverwrite(sess, sess.content)
						}
					}})
				}, func() {})
				ui.Show(func() bool {
					cf := cur().conflict
					return cf != nil && cf.disk != nil && cf.disk.ReadOnly == ""
				}, func() {
					kit.Button(app, kit.ButtonProps{Key: "file-conflict-keep", Label: func() string { return i18n.T("files.edKeep") }, Tooltip: func() string { return i18n.T("files.edKeepHint") }, Height: 24, OnClick: func() {
						if sess.content != nil {
							m.conflictKeep(sess, sess.content)
						}
					}})
				}, func() {})
			})
		}, func() {})
		shell.CompareDialog()
	})
}
