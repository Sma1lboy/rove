package files

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func contentView(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	c := sess.content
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
			neutralButton(app, func() string { return i18n.T("files.diffButton") }, "files-open-diff", func() {
				if p := sess.opened; p != "" {
					sess.scope.Set(scopeWorking)
					sess.locatePath = p
					m.bump(sess)
					m.app.RightPanel.Set("changes")
				}
			}, false)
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
			return c == nil || (c.loading && !c.ready)
		}, func() {
			pendingRows(app, 6, 28, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { sess.rev.Get(); return !c.ready && c.errMsg != "" }, func() {
				errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, c.errMsg) },
					func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return c.ready && c.kind == contentError }, func() {
					errorRow(app, func() string {
						sess.rev.Get()
						if c.decodeErr {
							return i18n.T("files.imageDecode")
						}
						return couldNotRead(app, c.errMsg)
					}, func() { m.reloadContentNow(sess) }, "files-content-retry", 12, 8, 12, 8, true)
				}, func() {
					ui.Show(func() bool { sess.rev.Get(); return c.ready && c.kind == contentHint }, func() {
						placeholderLine(app, func() string {
							sess.rev.Get()
							return hintText(c.hint)
						})
					}, func() {
						contentDynamic(app, m, sess, c)
					})
				})
			})
		})
	})
}

func (m *Model) editorView(sess *session, c *fileContent) ui.Element {
	if c.editor == nil {
		return ui.Box()
	}
	return editor.View(c.editor).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Key == ui.KeyS && ev.Mods == ui.Cmd {
			if s := sess.content; s != nil {
				m.saveContent(sess, s)
			}
			return true
		}
		return false
	}).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
}

func contentDynamic(app *state.App, m *Model, sess *session, c *fileContent) {
	sz := typeScale(app)
	ui.DynamicOn(func() string {
		sess.rev.Get()
		switch c.kind {
		case contentText:
			return "text|" + c.path
		case contentMarkdown:
			switch c.mode {
			case modeSource:
				return "md-src|" + c.path
			case modeEdit:
				return "md-edit|" + c.path
			}
			return "md|" + c.path
		case contentImage:
			return fmt.Sprintf("img|%s|%s|%d", c.path, c.rev, c.size)
		default:
			return "none"
		}
	}, func(key string) {
		switch {
		case c.kind == contentText || key == "md-src|"+c.path || key == "md-edit|"+c.path:
			m.editorView(sess, c)
		case c.kind == contentMarkdown:
			opts := m.markdownOptions(sess, c)
			found := &ui.TextHighlight{
				Terms:   func() []string { return []string{sess.mdQuery.Get()} },
				Current: func() int { return sess.mdMatch.Get() },
			}
			ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.FindBar(sess.mdFind, sess.mdQuery, found.Count, sess.mdMatch)
				ui.Shortcut(ui.Cmd, ui.KeyF, func() { sess.mdFind.Set(true) })
				ui.ScrollView().Style(
					s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(8, 12),
				).Children(func() {
					markdown.View(func() string {
						sess.rev.Get()
						if sess.content != nil {
							return sess.content.text
						}
						return ""
					}, opts).HighlightText(found)
				})
			})
		case (c.kind == contentPDF || c.kind == contentAudio) && c.web != nil:
			ui.Column().Style(
				s.Width(s.Fill), s.Height(480), s.Padding(12),
			).Children(func() {
				if c.kind == contentAudio {
					ui.Box().Style(s.Width(s.Fill), s.Height(96), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
						ui.WebView(c.web).Style(s.Width(s.Fill), s.Height(s.Fill))
					})
					return
				}
				ui.Box().Style(s.Width(s.Fill), s.Height(456), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
					ui.WebView(c.web).Style(s.Width(s.Fill), s.Height(456))
				})
			})
		case c.kind == contentVideo && c.video != nil:
			ui.ScrollView().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12),
			).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
					ui.Video(c.video).Fit(ui.Contain).Style(
						s.Width(s.Fill), s.Height(300), s.Radius(8),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
					)
					ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
						neutralButton(app, func() string {
							if c.video != nil && c.video.IsPlaying() {
								return i18n.T("files.videoPause")
							}
							return i18n.T("files.videoPlay")
						}, "video-toggle", func() {
							if c.video == nil {
								return
							}
							if c.video.Playing() {
								c.video.Pause()
							} else {
								c.video.Play()
							}
						}, false)
						ui.Text(func() string {
							if c.video == nil {
								return ""
							}
							return fmt.Sprintf("%s / %s", formatDuration(c.video.Position().Milliseconds()), formatDuration(c.video.Duration().Milliseconds()))
						}).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				})
			})
		case c.kind == contentImage:
			ui.ScrollView().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12),
			).Children(func() {
				box := ui.Column().Style(s.Width(s.Fill))
				if c.imgW > 0 && c.imgH > 0 {
					box.Style(s.MaxWidth(float32(c.imgW)))
				}
				box.Children(func() {
					img := ui.Image(func() ui.ImageSource {
						sess.rev.Get()
						if sess.content != nil {
							return sess.content.img
						}
						return nil
					}).Fit(ui.Contain).Style(s.Width(s.Fill))
					if c.imgW > 0 && c.imgH > 0 {
						img.Style(s.Height(s.Fit), s.AspectRatio(float32(c.imgW)/float32(c.imgH)))
					} else {
						img.Style(s.MaxWidth(s.Percent(100)))
					}
				})
			})
		}
	})
}
