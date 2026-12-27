package files

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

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
	sz := kit.Type(app)
	ui.DynamicOn(func() string {
		sess.rev.Get()
		if artifactShown(c) {
			return "artifact|" + c.path
		}
		switch c.kind {
		case contentVideo, contentPDF, contentAudio:
			return fmt.Sprintf("media|%s|%d|%d", c.path, c.kind, c.mediaGen)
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
		if strings.HasPrefix(key, "artifact|") {
			c.preview.View(app, sess.id, c.path)
			return
		}
		switch {
		case c.kind == contentText || key == "md-src|"+c.path || key == "md-edit|"+c.path:
			m.editorView(sess, c)
			return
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
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12),
			).Children(func() {
				if c.kind == contentAudio {
					ui.Column().Style(s.Width(s.Fill), s.Height(96), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
						ui.WebView(c.web).Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
					})
					return
				}
				ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
					ui.WebView(c.web).Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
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
						kit.Button(app, kit.ButtonProps{Key: "video-toggle", Label: func() string {
							if c.video != nil && c.video.IsPlaying() {
								return i18n.T("files.videoPause")
							}
							return i18n.T("files.videoPlay")
						}, OnClick: func() {
							if c.video == nil {
								return
							}
							if c.video.Playing() {
								c.video.Pause()
							} else {
								c.video.Play()
							}
						}})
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
		switch c.kind {
		case contentMarkdown, contentImage, contentPDF, contentAudio, contentVideo:
			m.reg.NotesBar(app, sess.id, c.path)
		}
	})
}

func artifactShown(c *fileContent) bool {
	return c != nil && c.preview != nil && (c.mode == modePreview || c.mode < 0)
}
