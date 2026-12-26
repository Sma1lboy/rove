package files

import (
	"fmt"
	"rove-native/internal/theme"
	"sort"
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
	sz := typeScale(app)
	action := func(key, labelKey, tipKey string, fn func()) {
		hover := ui.NewSignal(false)
		ui.ButtonBase().
			Key(key).
			Role(ui.RoleButton).
			Label(func() string { return i18n.T(labelKey) }).
			Tooltip(func() string { return i18n.T(tipKey) }).
			OnHover(hover.Set).
			OnClick(fn).
			Style(
				s.Height(18), s.Padding(0, 6), s.Radius(5), s.NoShrink(true),
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.2),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hover.Get() {
						return app.Palette.Get().Surface
					}
					return app.Palette.Get().Inset
				}),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			).
			Children(func() {
				ui.Text(func() string { return i18n.T(labelKey) }).
					Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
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
	ui.Column().Style(s.Width(s.Fill), s.Padding(4, 8, 4, 0)).Children(func() {
		if kind == "draft" {
			m.composerView(app, sess, id)
		} else {
			m.noteCardView(app, sess, id)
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
	sz := typeScale(app)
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
					m.miniIconButton(app, "pencil", "files.edit", "note-edit:"+id, func() {
						if n := find(); n != nil {
							m.editNote(sess, *n)
						}
					}, func() string {
						if n := find(); n != nil {
							return fmt.Sprintf(i18n.T("files.noteEdit"), noteLocation(*n))
						}
						return ""
					})
				})
				m.miniIconButton(app, "trash", "files.drop", "note-drop:"+id, func() {
					if n := find(); n != nil {
						m.dropNote(sess, *n)
					}
				}, func() string {
					if n := find(); n != nil {
						return fmt.Sprintf(i18n.T("files.noteDrop"), noteLocation(*n))
					}
					return ""
				})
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

// miniIconButton is a 22px icon action for note cards and tray rows.
func (m *Model) miniIconButton(app *state.App, iconName, labelKey, key string, onclick func(), label func() string) ui.Element {
	hover := ui.NewSignal(false)
	btn := ui.ButtonBase().
		Key(key).
		Role(ui.RoleButton).
		Label(label).
		Tooltip(func() string { return i18n.T(labelKey) }).
		OnHover(hover.Set).
		OnClick(onclick).
		Style(
			s.Width(22), s.Height(22), s.Radius(6), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		)
	btn.Children(func() {
		fileIcon(iconName).Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
	return btn
}

func (m *Model) composerView(app *state.App, sess *session, id string) {
	sz := typeScale(app)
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
			Style(
				s.Width(s.Fill), s.Height(56), s.MinHeight(0), s.Padding(4, 6), s.Radius(6),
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
			hover := ui.NewSignal(false)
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
			ui.ButtonBase().
				Key("note-submit:"+id).
				Role(ui.RoleButton).
				Label(submitLabel).
				Disabled(func() bool { return !ready() }).
				OnHover(hover.Set).
				OnClick(func() {
					if readyNow() {
						m.submitDraft(sess, id)
					}
				}).
				Style(
					s.Height(26), s.Padding(3, 12), s.Radius(8), s.NoShrink(true),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.2),
					s.Background(func() s.Color {
						if !ready() {
							return app.Palette.Get().Inset
						}
						if hover.Get() {
							return app.Palette.Get().Surface
						}
						return app.Palette.Get().Inset
					}),
					s.BorderWidth(1),
					s.BorderColor(func() s.Color {
						if hover.Get() && ready() {
							return app.Palette.Get().LineActive
						}
						return app.Palette.Get().Line
					}),
					s.Cursor(s.CursorPointer),
				).
				Children(func() {
					ui.Text(submitLabel).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
		})
	})
}

func traySummary(m *Model, s *session) string { return traySummaryWith(i18n.T, m, s) }

func traySummaryPeek(m *Model, s *session) string { return traySummaryWith(i18n.Peek, m, s) }

func traySummaryWith(t func(string) string, m *Model, s *session) string {
	unsent, sent := 0, 0
	for _, n := range s.notes {
		if n.SentAt == nil {
			unsent++
		} else {
			sent++
		}
	}
	drafts := len(m.draftsFor(s.id))
	parts := make([]string, 0, 3)
	switch {
	case unsent == 1:
		parts = append(parts, t("files.commentOne"))
	case unsent > 1:
		parts = append(parts, fmt.Sprintf(t("files.commentCount"), unsent))
	}
	if drafts > 0 {
		parts = append(parts, fmt.Sprintf(t("files.unfinishedCount"), drafts))
	}
	if sent > 0 {
		parts = append(parts, fmt.Sprintf(t("files.sentCount"), sent))
	}
	return strings.Join(parts, " · ")
}

func notesTray(app *state.App, m *Model, sess *session) ui.Element {
	return ui.Column().Style(
		s.Width(s.Fill), s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Show(func() bool {
			sess.rev.Get()
			return len(sess.notes) > 0 || len(m.draftsFor(sess.id)) > 0
		}, func() {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				m.trayHeader(app, sess)
				m.trayNotice(app, sess)
				ui.Show(func() bool { return sess.trayOpen.Get() }, func() {
					ui.DynamicOn(func() string {
						return fmt.Sprintf("%s|%s|%v", traySummaryPeek(m, sess), i18n.Current(), sess.rev.Get())
					}, func(_ string) {
						m.trayRows(app, sess)
					})
				}, func() {})
			})
		}, func() {})
	})
}

func (m *Model) trayHeader(app *state.App, sess *session) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	summary := func() string {
		sess.rev.Get()
		return traySummary(m, sess)
	}
	ui.Row().Style(s.Width(s.Fill), s.Padding(8, 12), s.Gap(12), s.Align(s.Center)).Children(func() {
		ui.ButtonBase().
			Key("notes-toggle").
			Role(ui.RoleButton).
			Label(summary).
			Expanded(func() bool { return sess.trayOpen.Get() }).
			OnHover(hover.Set).
			OnClick(func() { sess.trayOpen.Set(!sess.trayOpen.Peek()) }).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(24), s.Gap(8), s.Align(s.Center),
				s.Cursor(s.CursorPointer),
			).
			Children(func() {
				ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					fileIcon("chevron-down").Style(
						s.Width(10), s.Height(10),
						s.Rotate(func() float32 {
							if sess.trayOpen.Get() {
								return 0
							}
							return -90
						}),
					)
				})
				ui.Text(summary).Style(
					s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Underline(func() bool { return hover.Get() }),
				)
			})
		ui.Show(func() bool {
			sess.rev.Get()
			unsent := 0
			for _, n := range sess.notes {
				if n.SentAt == nil {
					unsent++
				}
			}
			return unsent > 0
		}, func() {
			neutralButton(app, func() string {
				sess.rev.Get()
				if sess.sending {
					return i18n.T("files.sending")
				}
				unsent := 0
				for _, n := range sess.notes {
					if n.SentAt == nil {
						unsent++
					}
				}
				return fmt.Sprintf(i18n.T("files.commentSend"), unsent)
			}, "notes-send", func() { m.sendNotes(sess) }, false)
		}, func() {})
	})
}

func (m *Model) trayNotice(app *state.App, sess *session) {
	sz := typeScale(app)
	ui.Show(func() bool { sess.rev.Get(); return sess.notice != "" }, func() {
		ui.Text(func() string {
			sess.rev.Get()
			return sess.notice
		}).Style(
			s.Width(s.Fill), s.Padding(0, 12, 6, 12), s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color {
				sess.rev.Get()
				if sess.noticeErr {
					return errorInk(app)
				}
				p := app.Palette.Get()
				return p.Success.Mix(p.Ink, 0.15)
			}),
		)
	}, func() {})
}

func (m *Model) trayRows(app *state.App, sess *session) {
	sz := typeScale(app)
	drafts := m.draftsFor(sess.id)
	var unsent, sent []diffComment
	for _, n := range sess.notes {
		if n.SentAt == nil {
			unsent = append(unsent, n)
		} else {
			sent = append(sent, n)
		}
	}
	sort.SliceStable(sent, func(i, j int) bool {
		return *sent[i].SentAt > *sent[j].SentAt
	})
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 4, 0), s.Gap(2)).Children(func() {
		for _, d := range drafts {
			draft := d
			body := draft.body.Peek()
			m.trayRow(app, sess, draftLabel(draft), strings.TrimSpace(body), i18n.Peek("files.unfinished"), "warning",
				"draft-show:"+draft.id, func() { m.showDraft(sess, draft) }, nil,
				"draft-drop:"+draft.id, func() { m.cancelDraft(sess, draft.id) })
		}
		for _, n := range unsent {
			note := n
			m.trayRow(app, sess, noteLocation(note), note.Body, "", "",
				"note-show:"+note.ID, func() { m.showNote(sess, note) },
				func() { m.editNote(sess, note) },
				"note-tray-drop:"+note.ID, func() { m.dropNote(sess, note) })
		}
		if len(sent) > 0 {
			ui.Row().Style(s.Width(s.Fill), s.Padding(6, 12, 2, 12), s.Align(s.Center), s.Gap(8)).Children(func() {
				ui.Text(fmt.Sprintf(i18n.Peek("files.sentCount"), len(sent))).Style(
					s.FontSize(sz.Meta), s.Grow(1), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				hover := ui.NewSignal(false)
				ui.ButtonBase().
					Key("notes-clear-sent").
					Role(ui.RoleButton).
					Label(func() string { return i18n.T("files.clearSent") }).
					OnHover(hover.Set).
					OnClick(func() { m.clearSent(sess) }).
					Style(s.Height(22), s.Padding(0, 6), s.Radius(6), s.Cursor(s.CursorPointer)).
					Children(func() {
						ui.Text(func() string { return i18n.T("files.clearSent") }).Style(
							s.FontSize(sz.Meta), s.SingleLine(true),
							s.TextColor(func() s.Color {
								p := app.Palette.Get()
								return p.Accent.Mix(p.Ink, 0.15)
							}),
							s.Underline(func() bool { return hover.Get() }),
						)
					})
			})
			for _, n := range sent {
				note := n
				m.trayRow(app, sess, noteLocation(note), note.Body, i18n.Peek("files.sentOnly"), "muted",
					"note-show:"+note.ID, func() { m.showNote(sess, note) }, nil,
					"note-tray-drop:"+note.ID, func() { m.dropNote(sess, note) })
			}
		}
	})
}

func (m *Model) trayRow(app *state.App, sess *session, label, body, chip, chipTone, showKey string, onShow, onEdit func(), dropKey string, onDrop func()) {
	sz := typeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Padding(2, 12), s.Gap(1)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(24), s.Align(s.Center), s.Gap(4)).Children(func() {
			hover := ui.NewSignal(false)
			ui.ButtonBase().
				Key(showKey).
				Role(ui.RoleButton).
				Label(func() string { return fmt.Sprintf(i18n.T("files.noteShow"), label) }).
				Tooltip(func() string { return i18n.T("files.showInDiff") }).
				OnHover(hover.Set).
				OnClick(onShow).
				Style(s.Grow(1), s.MinWidth(0), s.Height(24), s.Cursor(s.CursorPointer)).Children(func() {
				ui.Text(label).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Underline(func() bool { return hover.Get() }),
				)
			})
			if chip != "" {
				textCol := func() s.Color {
					p := app.Palette.Get()
					if chipTone == "warning" {
						return p.Warning.Mix(p.Ink, 0.15)
					}
					return p.Muted
				}
				bgCol := func() s.Color {
					p := app.Palette.Get()
					if chipTone == "warning" {
						return p.Warning.Alpha(0.14)
					}
					return p.Hover
				}
				ui.Text(chip).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.5),
					s.Padding(0, 8), s.Radius(8), s.NoShrink(true),
					s.Background(bgCol), s.TextColor(textCol),
				)
			}
			if onEdit != nil {
				m.miniIconButton(app, "pencil", "files.edit", "note-tray-edit:"+showKey, onEdit,
					func() string { return fmt.Sprintf(i18n.Peek("files.noteEdit"), label) })
			}
			m.miniIconButton(app, "trash", "files.drop", dropKey, onDrop,
				func() string { return fmt.Sprintf(i18n.Peek("files.noteDrop"), label) })
		})
		if body != "" {
			ui.Text(body).Style(
				s.Width(s.Fill), s.FontSize(sz.Meta), s.LineHeight(1.42),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}
