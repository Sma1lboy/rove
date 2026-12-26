package files

import (
	"fmt"
	"slices"
	"sort"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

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
		if m.working(s.id) {
			parts = append(parts, t("files.working"))
		}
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
					ui.Watch(func() string { return fmt.Sprintf("%d|%s", sess.rev.Get(), sess.diffSig) }, func(string, string) { m.loadFates(sess) })
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(280)).Children(func() {
						ui.DynamicOn(func() string {
							return fmt.Sprintf("%s|%s|%v", traySummaryPeek(m, sess), i18n.Current(), sess.rev.Get())
						}, func(_ string) {
							m.trayRows(app, sess)
						})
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
			m.trayRow(app, sess, draftLabel(draft), strings.TrimSpace(body), i18n.Peek("files.unfinished"), "warning", "",
				"draft-show:"+draft.id, func() { m.showDraft(sess, draft) }, nil,
				"draft-drop:"+draft.id, func() { m.discardDraft(sess, draft.id) })
		}
		for _, n := range unsent {
			note := n
			chip, tone, hint := "", "", ""
			if sess.dui.fates[note.ID] == fateChanged {
				chip, tone, hint = i18n.Peek("files.moved"), "warning", "files.movedHint"
			}
			m.trayRow(app, sess, noteLocation(note), note.Body, chip, tone, hint,
				"note-show:"+note.ID, func() { m.showNote(sess, note) },
				func() { m.editNote(sess, note) },
				"note-tray-drop:"+note.ID, func() { m.dropNote(sess, note) })
		}
		if len(sent) > 0 {
			ui.Row().Style(s.Width(s.Fill), s.Padding(6, 12, 2, 12), s.Align(s.Center), s.Gap(8)).Children(func() {
				ui.Text(i18n.Peek("files.sentTitle")).Style(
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
				chip, tone, hint := i18n.Peek("files.sentOnly"), "muted", ""
				switch sess.dui.fates[note.ID] {
				case fateChanged:
					chip, tone, hint = i18n.Peek("files.sentChanged"), "success", "files.sentChangedHint"
				case fateSame:
					chip = i18n.Peek("files.sentSame")
				}
				m.trayRow(app, sess, noteLocation(note), note.Body, chip, tone, hint,
					"note-show:"+note.ID, func() { m.showNote(sess, note) }, nil,
					"note-tray-drop:"+note.ID, func() { m.dropNote(sess, note) })
			}
		}
	})
}

func (m *Model) trayRow(app *state.App, sess *session, label, body, chip, chipTone, chipHint, showKey string, onShow, onEdit func(), dropKey string, onDrop func()) {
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
					switch chipTone {
					case "warning":
						return p.Warning.Mix(p.Ink, 0.15)
					case "success":
						return p.Success.Mix(p.Ink, 0.15)
					}
					return p.Muted
				}
				bgCol := func() s.Color {
					p := app.Palette.Get()
					switch chipTone {
					case "warning":
						return p.Warning.Alpha(0.14)
					case "success":
						return p.Success.Alpha(0.14)
					}
					return p.Hover
				}
				tag := ui.Text(chip).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.5),
					s.Padding(0, 8), s.Radius(8), s.NoShrink(true),
					s.Background(bgCol), s.TextColor(textCol),
				)
				if chipHint != "" {
					tag.Tooltip(func() string { return i18n.T(chipHint) })
				}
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

func (m *Model) working(taskID string) bool {
	t, ok := m.currentTask(taskID)
	return ok && t.RowStatus != nil && (t.RowStatus.Kind == "busy" || t.RowStatus.Kind == "running" || t.RowStatus.Kind == "working")
}

func (m *Model) loadFates(sess *session) {
	if sess.dui.fateAsk {
		return
	}
	notes := append([]diffComment(nil), sess.notes...)
	var paths []string
	key := sess.diffSig
	for _, n := range notes {
		if n.Code != "" {
			paths = append(paths, n.FilePath)
			key += "|" + n.ID + n.Code
		}
	}
	if len(paths) == 0 || key == sess.dui.fateKey {
		return
	}
	slices.Sort(paths)
	paths = slices.Compact(paths)
	sess.dui.fateAsk, sess.dui.fateKey = true, key
	id := sess.id
	texts := map[string]string{}
	m.async(func() error {
		for _, path := range paths {
			var reply previewReply
			if m.do("diff.file", map[string]any{"taskId": id, "path": path, "scope": "working", "content": true}, &reply) == nil && reply.Kind == "code" {
				texts[path] = reply.Text
			}
		}
		return nil
	}, func(error) {
		sess.dui.fateAsk = false
		sess.dui.fates = map[string]noteFateKind{}
		for _, n := range notes {
			if text, ok := texts[n.FilePath]; ok {
				sess.dui.fates[n.ID] = noteFateOf(n.Code, text)
			}
		}
		m.bump(sess)
	})
}
