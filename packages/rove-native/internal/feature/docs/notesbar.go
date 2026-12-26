package docs

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/state"
)

func openNoteForm(app *state.App, m *Model, e *docEntry) {
	text, from, to, ok := selectedPassage(e)
	if !ok {
		m.notify(trPeek("docNotes.selectFirst"))
		return
	}
	docText := e.td.State.Peek().Text
	place := placeOf(docText, from, to, text)
	e.notePlace = &place
	e.noteEditing = ""
	e.noteWhere.Set("")
	e.noteBody.Set("")
	e.noteOpen = true
	e.noteRev.Update(func(v int) int { return v + 1 })
}

func (e *docEntry) clearNoteForm() {
	e.notePlace = nil
	e.noteEditing = ""
	e.noteWhere.Set("")
	e.noteBody.Set("")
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
		e.clearNoteForm()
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
	e.clearNoteForm()
	e.noteRev.Update(func(v int) int { return v + 1 })
	return true
}

func noteTargetOwn(e *docEntry, m *Model) DocSession {
	tabID := firstEngineTab(m.app, e.taskID)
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
	var out []DocSession
	own := noteTargetOwn(e, m)
	out = append(out, own)
	seen := map[string]bool{own.TaskID + "::" + own.TabID: true}
	for _, session := range e.follows.sessions {
		key := session.TaskID + "::" + session.TabID
		if seen[key] {
			continue
		}
		if session.Follow != nil && !session.Follow.On {
			continue
		}
		seen[key] = true
		out = append(out, session)
	}
	return out
}

func noteTarget(e *docEntry, m *Model) DocSession {
	options := noteTargetOptions(e, m)
	if e.noteTarget != "" {
		for _, session := range options {
			if session.TaskID+"::"+session.TabID == e.noteTarget {
				return session
			}
		}
		for _, session := range e.follows.sessions {
			if session.TaskID+"::"+session.TabID == e.noteTarget {
				return session
			}
		}
	}
	if len(options) > 0 {
		return options[0]
	}
	return noteTargetOwn(e, m)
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
	message := notesMessage(e.name, list)
	e.noteSending = true
	e.noteErr = ""
	e.noteStatus = ""
	e.noteRev.Update(func(v int) int { return v + 1 })
	taskID, tabID, key := target.TaskID, target.TabID, e.key
	go func() {
		var reply struct {
			Delivered bool `json:"delivered"`
			Queued    bool `json:"queued"`
		}
		err := call(m.app, "tab.send", map[string]any{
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
				_ = call(m.app, "doc.follow", map[string]any{
					"taskId": taskID, "tabId": tabID, "name": e.name, "on": true, "why": "notes",
				}, nil)
				m.app.Post(func() { m.loadFollows(e, false) })
			}()
			e.noteStatus = fill(trPeek("docNotes.sent"), "session", sessionName(target))
			e.noteRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func notesBarView(app *state.App, m *Model, e *docEntry) {
	sz := editorui.TypeScale(app)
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
						ui.Button(func() string {
							chev := "▸"
							if e.noteOpen {
								chev = "▾"
							}
							if count == 1 {
								return chev + " " + tr("docNotes.countOne")
							}
							return chev + " " + fill(tr("docNotes.count"), "count", fmt.Sprint(count))
						}).Key("doc-notes-toggle").
							OnClick(func() {
								e.noteOpen = !e.noteOpen
								e.noteRev.Update(func(v int) int { return v + 1 })
							}).Style(editorui.LinkButtonStyle(app, sz)...)
						ui.Box().Style(s.Grow(1))
						target := noteTarget(e, m)
						targetBtn := ui.Button(func() string {
							options := noteTargetOptions(e, m)
							if len(options) > 0 && target.TaskID == e.taskID && target.TabID == options[0].TabID {
								return tr("docNotes.to") + " · " + tr("docNotes.thisSession")
							}
							return tr("docNotes.to") + " · " + sessionName(target)
						}).Key("doc-notes-target").
							OnClick(func() { e.noteMenuOpen.Set(!e.noteMenuOpen.Peek()) }).
							Style(editorui.ButtonStyle(app, 24)...)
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
											ui.Text(label).Style(
												s.FontSize(sz.Meta), s.Grow(1),
												s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
											)
											ui.Button(func() string { return tr("docNotes.action") }).Key("doc-note-edit:" + note.ID).
												OnClick(func() {
													m.saveNoteForm(e)
													e.noteEditing = note.ID
													e.notePlace = nil
													e.noteBody.Set(note.Body)
													e.noteRev.Update(func(v int) int { return v + 1 })
												}).Style(editorui.LinkButtonStyle(app, sz)...)
											ui.Button(func() string { return tr("docs.delete") }).Key("doc-note-drop:" + note.ID).
												OnClick(func() {
													m.notes.drop(e.key, map[string]bool{note.ID: true})
													if e.noteEditing == note.ID {
														e.clearNoteForm()
													}
													e.noteRev.Update(func(v int) int { return v + 1 })
												}).Style(editorui.LinkButtonStyle(app, sz)...)
										})
										ui.Text(note.Body).Style(
											s.FontSize(sz.Meta), s.Wrap(true),
											s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
										)
									})
								}
							})
						})
					}
				}
				if e.notePlace != nil || e.noteEditing != "" || count > 0 {
					ui.Text(func() string {
						if e.noteEditing != "" {
							return tr("docNotes.action")
						}
						if e.notePlace != nil {
							return linesLabel(*e.notePlace)
						}
						return tr("docNotes.action")
					}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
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
						Style(editorui.InputStyle(app, sz)...)
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
						ui.Button(func() string {
							if e.noteEditing != "" {
								return tr("docNotes.save")
							}
							return tr("docNotes.add")
						}).Key("doc-note-save").
							Disabled(func() bool {
								return e.noteSending || strings.TrimSpace(e.noteBody.Get()) == ""
							}).
							OnClick(func() { m.saveNoteForm(e) }).
							Style(editorui.ButtonStyle(app, 26)...)
						if e.noteEditing != "" {
							ui.Button(func() string { return tr("docNotes.cancel") }).Key("doc-note-cancel").
								OnClick(func() {
									e.clearNoteForm()
									e.noteRev.Update(func(v int) int { return v + 1 })
								}).Style(editorui.ButtonStyle(app, 26)...)
						}
						ui.Box().Style(s.Grow(1))
						if count > 0 {
							ui.Button(func() string {
								if e.noteSending {
									return tr("docNotes.sending")
								}
								return tr("docNotes.send")
							}).Key("doc-notes-send").
								Disabled(func() bool { e.noteRev.Get(); return e.noteSending }).
								OnClick(func() { m.sendNotes(e) }).
								Style(editorui.PrimaryButtonStyle(app, 26)...)
						}
					})
					ui.Show(func() bool { e.noteRev.Get(); return e.noteStatus != "" || e.noteErr != "" }, func() {
						ui.Text(func() string {
							if e.noteErr != "" {
								return e.noteErr
							}
							return e.noteStatus
						}).Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color {
							if e.noteErr != "" {
								return editorui.ErrorInk(app)
							}
							return app.Palette.Get().Muted
						}))
					}, func() {})
				}
			})
		})
	}, func() {})
}
