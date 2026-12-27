package files

import (
	"fmt"
	"math"
	"rove-native/internal/kit"
	"rove-native/internal/theme"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

// renderLineActions builds rove-web's row actions on the selected line:
// Comment opens the inline composer, Ask in chat puts the lines in the
// engine's prompt.
func (m *Model) renderLineActions(bar ui.Element, sess *session, path string, _ editor.DiffLineAction) {
	app := m.app
	action := func(key, labelKey, tipKey string, fn func()) {
		kit.Button(app, kit.ButtonProps{Key: key, Height: 18, OnClick: fn,
			Label:   func() string { return i18n.T(labelKey) },
			Tooltip: func() string { return i18n.T(tipKey) }})
	}
	bar.Style(
		s.Position(s.Absolute), s.Right(10), s.Top(0), s.Bottom(0),
		s.Direction(s.Horizontal), s.Align(s.Center), s.Justify(s.End), s.Gap(4),
	).Children(func() {
		action("line-comment:"+path, "files.comment", "files.comment", func() { m.commentPick(sess) })
		action("line-ask:"+path, "files.askInChat", "files.askInChatHint", func() {
			if p := sess.pick; p != nil {
				m.askInChat(sess, p.path, p.startLine, p.endLine)
			}
		})
	})
}

func (m *Model) renderAnnotation(sess *session, a editor.DiffAnnotation) {
	key, _ := a.Key.(string)
	kind, id, _ := strings.Cut(key, "|")
	app := m.app
	box := ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Padding(4, 8, 4, 0))
	box.Children(func() {
		if kind == "draft" {
			m.composerView(app, sess, id)
		} else {
			m.noteCardView(app, sess, id)
		}
	})
	ui.Watch(box.Size().Get, func(size, _ ui.Size) {
		h := size.Height
		if h <= 0 || math.Abs(float64(h-sess.dui.heights[key])) < 1 {
			return
		}
		if sess.dui.heights == nil {
			sess.dui.heights = map[string]float32{}
		}
		sess.dui.heights[key] = h
		m.dispatch(func() { m.refreshAnnotations(sess) })
	})
}

func (m *Model) adriftView(app *state.App, sess *session, path string) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Padding(4, 8), s.Gap(6)).Children(func() {
		for _, item := range m.adrift(sess, path) {
			item := item
			location, code := "", ""
			if d := m.findDraft(sess, item.draft); d != nil {
				location, code = draftLabel(d), d.code
			} else if n := m.noteByID(sess, item.note); n != nil {
				location, code = noteLocation(*n), n.Code
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				ui.Text(fmt.Sprintf(i18n.Peek("files.adrift"), location)).Style(
					s.Width(s.Fill), s.FontSize(sz.Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				if code != "" {
					lines := strings.Split(code, "\n")
					if len(lines) > 3 {
						lines = append(lines[:2], lines[2]+"…")
					}
					ui.Text(strings.Join(lines, "\n")).Selectable().Style(
						s.Width(s.Fill), s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
				if item.draft != "" {
					m.composerView(app, sess, item.draft)
				} else {
					m.noteCardView(app, sess, item.note)
				}
			})
		}
	})
}

func (m *Model) noteByID(sess *session, id string) *diffComment {
	for i := range sess.notes {
		if sess.notes[i].ID == id {
			return &sess.notes[i]
		}
	}
	return nil
}

func (m *Model) noteCardView(app *state.App, sess *session, id string) {
	sz := kit.Type(app)
	find := func() *diffComment {
		sess.rev.Get()
		return m.noteByID(sess, id)
	}
	ui.Show(func() bool { return find() != nil }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(6, 8), s.Radius(8), s.Gap(4),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Height(22), s.Align(s.Center), s.Gap(6)).Children(func() {
				ui.Text(func() string {
					if n := find(); n != nil {
						return noteLocation(*n)
					}
					return ""
				}).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Show(func() bool {
					n := find()
					return n != nil && n.SentAt != nil
				}, func() {
					ui.Text(func() string { return i18n.T("files.sentOnly") }).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.5), s.Padding(0, 8), s.Radius(8),
						s.Background(func() s.Color { return app.Palette.Get().Hover }),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {
					kit.IconButton(app, kit.IconButtonProps{Key: "note-edit:" + id, SVG: fileSVG("pencil"), Size: 22, IconSize: 14, Label: func() string {
						if n := find(); n != nil {
							return fmt.Sprintf(i18n.T("files.noteEdit"), noteLocation(*n))
						}
						return ""
					}, OnClick: func() {
						if n := find(); n != nil {
							m.editNote(sess, *n)
						}
					}})
				})
				kit.IconButton(app, kit.IconButtonProps{Key: "note-drop:" + id, SVG: fileSVG("trash"), Size: 22, IconSize: 14, Label: func() string {
					if n := find(); n != nil {
						return fmt.Sprintf(i18n.T("files.noteDrop"), noteLocation(*n))
					}
					return ""
				}, OnClick: func() {
					if n := find(); n != nil {
						m.dropNote(sess, *n)
					}
				}})
			})
			ui.Text(func() string {
				if n := find(); n != nil {
					return n.Body
				}
				return ""
			}).Selectable().Style(
				s.Width(s.Fill), s.FontSize(sz.Meta), s.LineHeight(1.42),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	}, func() {})
}

func (m *Model) composerView(app *state.App, sess *session, id string) {
	sz := kit.Type(app)
	d := m.findDraft(sess, id)
	if d == nil {
		return
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(6, 8), s.Radius(8), s.Gap(6),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if cur := m.findDraft(sess, id); cur != nil && cur.err != "" {
				return errorInk(app)
			}
			return app.Palette.Get().Line
		}),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		ui.Text(func() string {
			sess.rev.Get()
			if cur := m.findDraft(sess, id); cur != nil {
				return draftLabel(cur)
			}
			return ""
		}).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Watch(d.body.Get, func(string, string) { m.persistDrafts() })
		saving := func() bool {
			sess.rev.Get()
			cur := m.findDraft(sess, id)
			return cur != nil && cur.saving
		}
		ui.TextArea(d.body).
			Placeholder(func() string { return i18n.T("files.notePlaceholder") }).
			OnSubmit(func() { m.submitDraft(sess, id) }).
			OnTextKey(func(k ui.TextKey) bool {
				if k.Key == ui.KeyEscape {
					m.leaveDraft(sess, id)
					return true
				}
				return false
			}).
			Lines(3, 12).
			Key("note-input:"+id).
			Label(func() string {
				sess.rev.Get()
				cur := m.findDraft(sess, id)
				if cur == nil {
					return ""
				}
				key := "files.noteOn"
				if cur.noteID != "" {
					key = "files.noteEditOn"
				}
				return fmt.Sprintf(i18n.T(key), draftLabel(cur))
			}).
			AutoFocus().
			Disabled(saving).
			Style(
				s.Width(s.Fill), s.Padding(4, 6), s.Radius(6),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
				s.Font(theme.MonoFont), s.FontSize(sz.Mono),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)),
			)
		ui.Show(func() bool {
			sess.rev.Get()
			cur := m.findDraft(sess, id)
			return cur != nil && cur.err != ""
		}, func() {
			ui.Text(func() string {
				sess.rev.Get()
				if cur := m.findDraft(sess, id); cur != nil {
					return cur.err
				}
				return ""
			}).Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color { return errorInk(app) }))
		}, func() {})
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(12)).Children(func() {
			ready := func() bool {
				sess.rev.Get()
				cur := m.findDraft(sess, id)
				return cur != nil && !cur.saving && strings.TrimSpace(cur.body.Get()) != ""
			}
			readyNow := func() bool {
				if sess.rev.Get(); true {
					cur := m.findDraft(sess, id)
					return cur != nil && !cur.saving && strings.TrimSpace(cur.body.Peek()) != ""
				}
				return false
			}
			submitLabel := func() string {
				sess.rev.Get()
				cur := m.findDraft(sess, id)
				if cur != nil && cur.noteID != "" {
					if n := m.noteByID(sess, cur.noteID); n != nil && n.SentAt == nil {
						return i18n.T("files.noteSave")
					}
				}
				return i18n.T("files.noteAdd")
			}
			kit.Button(app, kit.ButtonProps{Key: "note-submit:" + id, Label: submitLabel, Height: 26,
				Disabled: func() bool { return !ready() },
				OnClick: func() {
					if readyNow() {
						m.submitDraft(sess, id)
					}
				}})
			kit.Button(app, kit.ButtonProps{Key: "note-cancel:" + id, Height: 26, Disabled: saving,
				Label:   func() string { return i18n.T("files.noteCancel") },
				OnClick: func() { m.discardDraft(sess, id) }})
		})
	})
}
