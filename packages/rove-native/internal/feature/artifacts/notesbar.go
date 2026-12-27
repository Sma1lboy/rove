package artifacts

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// Sends on their way, by note key; kept past the view so leaving a file and
// coming back cannot send twice.
var notesSending = map[string]bool{}

// A send whose outcome is unknown, by note key: sending the same message again
// carries the same key, so the daemon delivers it once.
var notesDoubt = map[string]noteSend{}

type noteSend struct{ message, once string }

func newOnce() string {
	var b [12]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

type notesBarState struct {
	reg    *feature.Registry
	app    *state.App
	ctx    *ui.Context
	taskID string
	path   string
	key    string
	store  *noteStore
	rev    *ui.Signal[int]
	open   *ui.Signal[bool]
	where  *ui.Signal[string]
	body   *ui.Signal[string]
}

func notesBar(app *state.App, reg *feature.Registry, ctx *ui.Context, taskID, path string) {
	st := &notesBarState{
		app:    app,
		reg:    reg,
		ctx:    ctx,
		taskID: taskID,
		path:   path,
		key:    noteKey(taskID, path),
		store:  storeFor(app),
		rev:    ui.NewSignal(0),
		open:   ui.NewSignal(false),
		where:  ui.NewSignal(""),
		body:   ui.NewSignal(""),
	}
	st.load()
	st.render()
}

func (st *notesBarState) notes() []artifactNote { return st.store.list(st.key) }

// edited is the note the fields are editing, if it still exists.
func (st *notesBarState) edited() (artifactNote, bool) {
	id := st.store.editing(st.key)
	for _, n := range st.notes() {
		if n.ID == id {
			return n, true
		}
	}
	return artifactNote{}, false
}

// load fills the fields from the draft, else from the note being edited.
func (st *notesBarState) load() {
	n, _ := st.edited()
	d, ok := st.store.draft(st.key, n.ID)
	if !ok {
		d = noteDraft{Where: n.Where, Body: n.Body}
	}
	st.where.Set(d.Where)
	st.body.Set(d.Body)
}

func (st *notesBarState) typed() {
	n, _ := st.edited()
	d := noteDraft{Where: st.where.Peek(), Body: st.body.Peek()}
	if d == (noteDraft{Where: n.Where, Body: n.Body}) {
		st.store.setDraft(st.key, n.ID, nil)
		return
	}
	st.store.setDraft(st.key, n.ID, &d)
}

func (st *notesBarState) edit(id string) {
	st.store.setEditing(st.key, id)
	st.load()
	st.bump()
}

func (st *notesBarState) countLabel() string {
	switch n := len(st.notes()); n {
	case 0:
		return tr("artifactNotes.title")
	case 1:
		return tr("artifactNotes.countOne")
	default:
		return fill(tr("artifactNotes.count"), "count", strconv.Itoa(n))
	}
}

func (st *notesBarState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (st *notesBarState) save() {
	n, editing := st.edited()
	if editing {
		if !st.store.edit(st.key, n.ID, st.where.Peek(), st.body.Peek()) {
			return
		}
		st.store.setDraft(st.key, n.ID, nil)
		st.store.setEditing(st.key, "")
	} else {
		if !st.store.add(st.key, st.where.Peek(), st.body.Peek()) {
			return
		}
		st.store.setDraft(st.key, "", nil)
	}
	st.load()
	st.bump()
}

func (st *notesBarState) cancel() {
	n, ok := st.edited()
	if !ok {
		return
	}
	dropped, had := st.store.draft(st.key, n.ID)
	st.store.setDraft(st.key, n.ID, nil)
	st.edit("")
	if had {
		kit.ToastAction(st.ctx, "", tr("artifactNotes.dropped"), tr("artifactNotes.restore"), func() {
			if _, typed := st.store.draft(st.key, n.ID); !typed {
				st.store.setDraft(st.key, n.ID, &dropped)
			}
			st.edit(n.ID)
		})
	}
}

func sendFailure(err error) string {
	switch kit.ErrorCode(err) {
	case "UNKNOWN_OP":
		return tr("artifactNotes.oldBridge")
	case "AWAITING_PERMISSION":
		return tr("artifactNotes.atMenu")
	}
	return kit.ErrorText(err)
}

func (st *notesBarState) send() {
	if notesSending[st.key] {
		return
	}
	st.save()
	list := st.notes()
	if len(list) == 0 {
		return
	}
	tabID := pickTabID(st.app, st.taskID, st.reg.CurrentTab(st.app, st.taskID))
	if tabID == "" {
		kit.Toast(st.ctx, "", tr("artifactNotes.noSession"))
		return
	}
	message := reviewMessage(st.path, list)
	send := notesDoubt[st.key]
	if send.message != message {
		send = noteSend{message, newOnce()}
	}
	notesSending[st.key] = true
	st.bump()
	type sendReply struct {
		Delivered bool   `json:"delivered"`
		Reason    string `json:"reason"`
	}
	kit.Go(st.app, requestTimeout, "tab.send", map[string]any{
		"taskId": st.taskID,
		"tabId":  tabID,
		"prompt": message,
		"aside":  true,
		"once":   send.once,
	}, func(reply sendReply, err error) {
		delete(notesSending, st.key)
		delete(notesDoubt, st.key)
		if kit.Uncertain(err) {
			// A spent key answers no more; the next send needs a new one.
			var api *bridge.APIError
			if !errors.As(err, &api) || !api.Spent {
				notesDoubt[st.key] = send
			}
		}
		switch {
		case kit.Uncertain(err):
			// The notes stay: only the conversation can tell whether they came.
			kit.ToastAction(st.ctx, "", tr("artifactNotes.unsure"), tr("artifactNotes.show"), func() {
				st.app.Selected.Set(st.taskID)
				st.app.Page.Set(st.reg.DefaultPage())
				st.reg.SelectTab(st.app, st.taskID, tabID)
			})
		case err != nil:
			kit.Toast(st.ctx, "", sendFailure(err))
		case !reply.Delivered:
			kit.Toast(st.ctx, "", fill(tr("artifactNotes.notSent"), "reason", reply.Reason))
		default:
			st.store.sent(st.key, list)
			st.load()
			if len(list) == 1 {
				kit.Toast(st.ctx, "", tr("artifactNotes.sentOne"))
			} else {
				kit.Toast(st.ctx, "", fill(tr("artifactNotes.sent"), "count", strconv.Itoa(len(list))))
			}
		}
		st.bump()
	})
}

func (st *notesBarState) render() {
	app := st.app
	sz := kit.Type(app)
	has := func() bool { st.rev.Get(); return len(st.notes()) > 0 }
	ui.Column().Style(
		s.Width(s.Fill), s.NoShrink(true), s.MaxHeight(s.Percent(50)),
		s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(8, 12), s.Gap(12), s.Align(s.Center), s.NoShrink(true)).Children(func() {
			ui.ButtonBase().Key("artifact-notes-toggle").Role(ui.RoleButton).
				Label(func() string { st.rev.Get(); return st.countLabel() }).
				Expanded(st.open.Get).
				OnClick(func() { st.open.Set(!st.open.Peek()) }).
				Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center), s.Cursor(s.CursorPointer), s.Radius(8)).
				Children(func() {
					chevron := func(name string) {
						icons.Icon(name).Style(s.Width(12), s.Height(12), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
					}
					ui.Show(st.open.Get, func() { chevron("chevron-down") }, func() { chevron("chevron-right") })
					ui.Text(func() string { st.rev.Get(); return st.countLabel() }).Style(s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				})
			ui.Show(has, func() {
				kit.Button(app, kit.ButtonProps{Key: "artifact-notes-send", Height: 26, OnClick: st.send,
					Label: func() string {
						st.rev.Get()
						if notesSending[st.key] {
							return tr("artifactNotes.sending")
						}
						return tr("artifactNotes.send")
					},
					Disabled: func() bool { st.rev.Get(); return notesSending[st.key] },
				})
			}, func() {})
		})
		ui.Show(st.open.Get, func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Padding(0, 12, 8, 12), s.Gap(8)).Children(st.renderForm)
		}, func() {})
	})
}

func (st *notesBarState) renderForm() {
	app := st.app
	sz := kit.Type(app)
	ui.DynamicOn(func() int { return st.rev.Get() }, func(int) {
		for _, note := range st.notes() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start), s.Padding(4, 0)).Children(func() {
				ui.RichText(func() {
					if note.Where != "" {
						ui.Spans([]ui.Span{{Text: "[" + note.Where + "] ", Style: s.TextColor(app.Palette.Peek().Muted)}})
					}
					ui.Spans([]ui.Span{{Text: note.Body}})
				}).Selectable().Style(
					s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				kit.Button(app, kit.ButtonProps{Key: "artifact-note-edit:" + note.ID, Height: 24,
					Label:   func() string { return tr("artifactNotes.edit") },
					OnClick: func() { st.edit(note.ID) }})
				kit.Button(app, kit.ButtonProps{Key: "artifact-note-drop:" + note.ID, Height: 24,
					Label: func() string { return tr("artifactNotes.drop") },
					OnClick: func() {
						st.store.drop(st.key, note.ID)
						st.load()
						st.bump()
					}})
			})
		}
	})
	where := ui.TextInput(st.where).
		Placeholder(func() string { return tr("artifactNotes.where") }).
		Label(func() string { return tr("artifactNotes.where") }).
		Key("artifact-note-where")
	where.Style(editorui.InputStyle(app, sz)...)
	where.OnChange(st.typed)
	body := ui.TextArea(st.body)
	body.Lines(2, 6).Placeholder(func() string { return tr("artifactNotes.body") })
	body.Label(func() string { return tr("artifactNotes.body") }).Key("artifact-note-body")
	body.OnTextKey(func(k ui.TextKey) bool {
		if k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
			st.save()
			return true
		}
		return false
	})
	body.Style(editorui.InputStyle(app, sz)...)
	body.OnChange(st.typed)
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		kit.Button(app, kit.ButtonProps{Key: "artifact-note-save", Height: 24, OnClick: st.save,
			Label: func() string {
				st.rev.Get()
				if _, editing := st.edited(); editing {
					return tr("artifactNotes.save")
				}
				return tr("artifactNotes.add")
			},
			Disabled: func() bool { return strings.TrimSpace(st.body.Get()) == "" },
		})
		ui.Show(func() bool { st.rev.Get(); _, editing := st.edited(); return editing }, func() {
			kit.Button(app, kit.ButtonProps{Key: "artifact-note-cancel", Height: 24, OnClick: st.cancel,
				Label: func() string { return tr("artifactNotes.cancel") }})
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return len(st.notes()) > 0 }, func() {
			ui.Box().Style(s.Grow(1))
			kit.Link(app, "artifact-note-clear", func() string { return tr("artifactNotes.clear") }, func() {
				st.store.clear(st.key)
				st.load()
				st.bump()
			}, kit.Muted)
		}, func() {})
	})
}
