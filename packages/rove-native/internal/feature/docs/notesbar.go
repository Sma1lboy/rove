package docs

import (
	"fmt"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/feature/workspace"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func openNoteForm(app *state.App, m *Model, e *docEntry) {
	text, from, to, ok := selectedPassage(e)
	if !ok {
		m.notify(trPeek("docNotes.selectFirst"))
		return
	}
	m.saveNoteForm(e)
	docText := e.td.State.Peek().Text
	place := placeOf(docText, from, to, text)
	e.notePlace = &place
	e.noteEditing = ""
	e.noteWhere.Set("")
	e.noteBody.Set("")
	e.noteRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) noted(e *docEntry) []string {
	var out []string
	for _, note := range m.notes.get(e.key) {
		if note.Fate != "gone" {
			out = append(out, note.Text)
		}
	}
	if e.notePlace != nil {
		out = append(out, e.notePlace.Text)
	}
	return out
}

func (m *Model) keepForm(e *docEntry) {
	m.notes.setForm(e.key, noteForm{Body: e.noteBody.Peek(), Editing: e.noteEditing, Place: e.notePlace})
}

func (m *Model) clearNoteForm(e *docEntry) {
	m.notes.setForm(e.key, noteForm{})
	e.notePlace = nil
	e.noteEditing = ""
	e.noteWhere.Set("")
	e.noteBody.Set("")
	e.noteRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) saveNoteForm(e *docEntry) bool {
	body := strings.TrimSpace(e.noteBody.Peek())
	if body == "" {
		return false
	}
	if e.noteEditing != "" {
		if !m.notes.edit(e.key, e.noteEditing, body) {
			return false
		}
		m.clearNoteForm(e)
		e.noteRev.Update(func(v int) int { return v + 1 })
		return true
	}
	if e.notePlace == nil {
		m.notify(trPeek("docNotes.selectFirst"))
		return false
	}
	place := *e.notePlace
	if !m.notes.add(e.key, place, body) {
		return false
	}
	m.clearNoteForm(e)
	e.noteRev.Update(func(v int) int { return v + 1 })
	return true
}

func noteTargetOwn(e *docEntry, m *Model) DocSession {
	tabID, _ := workspace.EngineTab(m.app, m.registry, e.taskID)
	if tabID == "" {
		tabID = firstEngineTab(m.app, e.taskID)
	}
	title := ""
	for _, task := range m.app.Tasks.Peek() {
		if task.ID == e.taskID {
			title = task.Title
			break
		}
	}
	return DocSession{TaskID: e.taskID, TabID: tabID, Title: title}
}

func noteTargetOptions(e *docEntry, m *Model) []DocSession {
	own := noteTargetOwn(e, m)
	out := slices.Clone(e.follows.sessions)
	if len(out) == 0 {
		out = []DocSession{own}
	}
	rank := func(row DocSession) int {
		switch {
		case row.TaskID == own.TaskID && row.TabID == own.TabID:
			return 0
		case row.TaskID == own.TaskID:
			return 1
		case row.Follow != nil && row.Follow.On:
			return 2
		}
		return 3
	}
	slices.SortStableFunc(out, func(a, b DocSession) int { return rank(a) - rank(b) })
	return out
}

func noteTarget(e *docEntry, m *Model) DocSession {
	options := noteTargetOptions(e, m)
	for _, session := range options {
		if session.TaskID+"::"+session.TabID == e.noteTarget {
			return session
		}
	}
	return options[0]
}

func (m *Model) sendNotes(e *docEntry) {
	if e.noteSending {
		return
	}
	m.saveNoteForm(e)
	docText := e.td.State.Peek().Text
	raw := m.notes.get(e.key)
	if len(raw) == 0 {
		return
	}
	list := make([]DocNote, len(raw))
	for i, note := range raw {
		list[i] = note
		list[i].NotePlace = followPlace(note.NotePlace, docText)
	}
	target := noteTarget(e, m)
	message := notesMessage(e.path(), list)
	e.noteSending = true
	e.noteErr = ""
	e.noteRev.Update(func(v int) int { return v + 1 })
	taskID, tabID, key := target.TaskID, target.TabID, e.key
	go func() {
		var reply struct {
			Delivered bool `json:"delivered"`
			Queued    bool `json:"queued"`
		}
		err := kit.Call(m.app, callTimeout, "tab.send", map[string]any{
			"taskId": taskID, "tabId": tabID, "prompt": message, "aside": true,
		}, &reply)
		if err == nil && !reply.Delivered && !reply.Queued {
			err = fmt.Errorf("%s", trPeek("docs.noInput"))
		}
		m.app.Post(func() {
			e.noteSending = false
			if err != nil {
				e.noteErr = docErrorText(err)
				e.noteRev.Update(func(v int) int { return v + 1 })
				return
			}
			m.notes.dropSent(key, list)
			go func() {
				_ = kit.Call(m.app, callTimeout, "doc.follow", map[string]any{
					"taskId": taskID, "tabId": tabID, "name": e.name, "on": true, "why": "notes",
				}, nil)
				m.app.Post(func() { m.loadFollows(e, false) })
			}()
			m.notify(fill(trPeek("docNotes.sent"), "session", sessionName(target)))
			e.noteRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func notesBarView(app *state.App, m *Model, e *docEntry) {
	sz := kit.Type(app)
	ui.Watch(e.noteBody.Get, func(string, string) { m.keepForm(e) })
	ui.Watch(func() string { return e.td.State.Get().Text }, func(text, _ string) {
		m.notes.followNotes(e.key, text, func() {
			e.noteRev.Update(func(v int) int { return v + 1 })
		})
	})
	ui.Show(func() bool {
		e.noteRev.Get()
		notes := m.notes.get(e.key)
		writing := e.notePlace != nil || e.noteEditing != ""
		return len(notes) > 0 || writing
	}, func() {
		ui.Dynamic(func() {
			e.noteRev.Get()
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(6, 10), s.Gap(4),
				s.BorderWidth(1, 0, 0, 0),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				notes := m.notes.get(e.key)
				count := len(notes)
				if count > 0 {
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
						kit.Link(app, "doc-notes-toggle", func() string {
							chev := "▸"
							if e.noteOpen {
								chev = "▾"
							}
							if count == 1 {
								return chev + " " + tr("docNotes.countOne")
							}
							return chev + " " + fill(tr("docNotes.count"), "count", fmt.Sprint(count))
						}, func() {
							e.noteOpen = !e.noteOpen
							e.noteRev.Update(func(v int) int { return v + 1 })
						}, kit.Muted)
						ui.Box().Style(s.Grow(1))
						ui.Text(func() string { return tr("docNotes.to") }).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
						target := noteTarget(e, m)
						targetBtn := kit.Button(app, kit.ButtonProps{Key: "doc-notes-target", Label: func() string {
							options := noteTargetOptions(e, m)
							if len(options) > 0 && target.TaskID == e.taskID && target.TabID == options[0].TabID {
								return tr("docNotes.thisSession") + " ▾"
							}
							return sessionName(target) + " ▾"
						}, Height: 24, OnClick: func() { e.noteMenuOpen.Set(!e.noteMenuOpen.Peek()) }})
						ui.Popover(targetBtn, e.noteMenuOpen, func(panel ui.Element) {
							panel.Style(s.Width(220), s.Padding(4))
							options := noteTargetOptions(e, m)
							if len(options) == 0 {
								return
							}
							for i, session := range options {
								sess := session
								label := sessionName(sess)
								if i == 0 && sess.TaskID == e.taskID {
									label = tr("docNotes.thisSession")
								}
								ui.Button(label).Key("doc-notes-target:"+sess.TaskID+"::"+sess.TabID).
									OnClick(func() {
										e.noteTarget = sess.TaskID + "::" + sess.TabID
										e.noteMenuOpen.Set(false)
										e.noteRev.Update(func(v int) int { return v + 1 })
									}).Style(
									s.Width(s.Fill), s.Height(26), s.Padding(0, 8), s.Justify(s.Start), s.FontSize(sz.Meta),
									s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
							}
						})
						kit.Button(app, kit.ButtonProps{Key: "doc-notes-send", Label: func() string {
							if e.noteSending {
								return tr("docNotes.sending")
							}
							return tr("docNotes.send")
						}, Tone: kit.Primary, Height: 26, Disabled: func() bool { e.noteRev.Get(); return e.noteSending }, OnClick: func() { m.sendNotes(e) }})
					})
					if e.noteOpen {
						ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(160)).Children(func() {
							ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
								for i := range notes {
									note := notes[i]
									ui.Column().Style(
										s.Width(s.Fill), s.Padding(4, 6), s.Gap(2), s.Radius(6),
										s.Background(func() s.Color { return app.Palette.Get().Paper }),
									).Children(func() {
										ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
											label := linesLabel(note.NotePlace)
											if note.Fate == "changed" {
												label += " · " + tr("docNotes.changed")
											}
											ui.Box().Style(s.Grow(1)).Children(func() {
												if m.formatted(e) {
													kit.Link(app, "doc-note-show:"+note.ID, func() string { return label }, func() { m.richView(e).Show(note.Text) })
													return
												}
												ui.Text(label).Style(s.FontSize(sz.Meta))
											})
											kit.IconButton(app, kit.IconButtonProps{Key: "doc-note-edit:" + note.ID, Icon: "pencil", Size: 22, IconSize: 14, Label: func() string { return tr("docNotes.edit") }, OnClick: func() {
												m.saveNoteForm(e)
												e.noteEditing = note.ID
												e.notePlace = nil
												e.noteBody.Set(note.Body)
												e.noteRev.Update(func(v int) int { return v + 1 })
											}})
											kit.IconButton(app, kit.IconButtonProps{Key: "doc-note-drop:" + note.ID, Icon: "trash", Size: 22, IconSize: 14, Label: func() string { return tr("docNotes.drop") }, OnClick: func() {
												m.notes.drop(e.key, map[string]bool{note.ID: true})
												if e.noteEditing == note.ID {
													m.clearNoteForm(e)
												}
												e.noteRev.Update(func(v int) int { return v + 1 })
											}})
										})
										ui.Text(note.Body).Style(
											s.FontSize(sz.Meta), s.Wrap(true), s.MaxLines(2),
											s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
										)
									})
								}
							})
						})
					}
				}
				if e.notePlace != nil || e.noteEditing != "" {
					quoted := ""
					if e.notePlace != nil {
						quoted = e.notePlace.Text
					}
					for _, note := range notes {
						if note.ID == e.noteEditing {
							quoted = note.Text
						}
					}
					ui.Row().Style(s.Width(s.Fill), s.Padding(0, 0, 0, 8), s.BorderWidth(0, 0, 0, 2),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
						ui.Text(quoted).Style(s.FontSize(sz.Meta), s.Wrap(true), s.MaxLines(2), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					})
					bodyIn := ui.TextArea(e.noteBody).
						Lines(2, 6).
						Placeholder(func() string { return tr("docNotes.body") }).
						OnTextKey(func(k ui.TextKey) bool {
							if k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
								m.saveNoteForm(e)
								return true
							}
							return false
						})
					bodyIn.Label(func() string { return tr("docNotes.body") }).
						Key("doc-note-body").
						Style(append(editorui.InputStyle(app, sz), s.MinHeight(96))...)
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
						kit.Button(app, kit.ButtonProps{Key: "doc-note-save", Label: func() string {
							if e.noteEditing != "" {
								return tr("docNotes.save")
							}
							return tr("docNotes.add")
						}, Height: 26, Disabled: func() bool {
							return e.noteSending || strings.TrimSpace(e.noteBody.Get()) == ""
						}, OnClick: func() { m.saveNoteForm(e) }})
						kit.Button(app, kit.ButtonProps{Key: "doc-note-cancel", Label: func() string { return tr("docNotes.cancel") }, Height: 26, OnClick: func() {
							m.clearNoteForm(e)
							e.noteRev.Update(func(v int) int { return v + 1 })
						}})
					})
				}
				ui.Show(func() bool { e.noteRev.Get(); return e.noteErr != "" }, func() {
					ui.Text(func() string { return e.noteErr }).Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
				}, func() {})
			})
		})
	}, func() {})
}
