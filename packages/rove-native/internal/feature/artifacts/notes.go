package artifacts

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type artifactNote struct {
	ID    string `json:"id"`
	Where string `json:"where"`
	Body  string `json:"body"`
}

type persistedNotes struct {
	Version int                       `json:"version"`
	Seq     int                       `json:"seq"`
	Notes   map[string][]artifactNote `json:"notes"`
}

type noteStore struct {
	mu     sync.Mutex
	path   string
	notes  map[string][]artifactNote
	seq    int
	loaded bool
}

var noteStores sync.Map

func storeFor(app *state.App) *noteStore {
	if v, ok := noteStores.Load(app); ok {
		return v.(*noteStore)
	}
	st := &noteStore{notes: map[string][]artifactNote{}}
	if app != nil && app.StateDir != "" {
		st.path = filepath.Join(app.StateDir, "artifact-notes.json")
		st.load()
	}
	actual, _ := noteStores.LoadOrStore(app, st)
	return actual.(*noteStore)
}

func (st *noteStore) load() {
	st.mu.Lock()
	defer st.mu.Unlock()
	if st.loaded {
		return
	}
	st.loaded = true
	data, err := os.ReadFile(st.path)
	if err != nil {
		return
	}
	var saved persistedNotes
	if json.Unmarshal(data, &saved) != nil || saved.Version != 1 {
		return
	}
	if saved.Notes != nil {
		st.notes = saved.Notes
	}
	st.seq = saved.Seq
}

func (st *noteStore) saveLocked() {
	if st.path == "" {
		return
	}
	data, err := json.Marshal(persistedNotes{Version: 1, Seq: st.seq, Notes: st.notes})
	if err != nil {
		return
	}
	dir := filepath.Dir(st.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		log.Printf("[rove-native] artifact notes dir: %v", err)
		return
	}
	tmp := st.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] artifact notes save: %v", err)
		return
	}
	if err := os.Rename(tmp, st.path); err != nil {
		log.Printf("[rove-native] artifact notes rename: %v", err)
	}
}

func noteKey(taskID, path string) string { return taskID + "\x00" + path }

func (st *noteStore) list(key string) []artifactNote {
	st.mu.Lock()
	defer st.mu.Unlock()
	return append([]artifactNote(nil), st.notes[key]...)
}

func (st *noteStore) add(key, where, body string) bool {
	body = strings.TrimSpace(body)
	where = strings.TrimSpace(where)
	if body == "" {
		return false
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	st.seq++
	st.notes[key] = append(st.notes[key], artifactNote{ID: "n" + strconv.Itoa(st.seq), Where: where, Body: body})
	st.saveLocked()
	return true
}

func (st *noteStore) edit(key, id, where, body string) bool {
	body = strings.TrimSpace(body)
	where = strings.TrimSpace(where)
	if body == "" {
		return false
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	list := st.notes[key]
	for i := range list {
		if list[i].ID == id {
			list[i].Where = where
			list[i].Body = body
			st.notes[key] = list
			st.saveLocked()
			return true
		}
	}
	return false
}

func (st *noteStore) drop(key, id string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	list := st.notes[key]
	out := list[:0]
	for _, n := range list {
		if n.ID != id {
			out = append(out, n)
		}
	}
	st.notes[key] = out
	st.saveLocked()
}

func (st *noteStore) clear(key string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.notes[key] = nil
	st.saveLocked()
}

func reviewMessage(path string, notes []artifactNote) string {
	if len(notes) == 0 {
		return ""
	}
	head := fill(tr("artifactNotes.message"), "path", path, "count", strconv.Itoa(len(notes)))
	lines := []string{head}
	for i, n := range notes {
		body := strings.ReplaceAll(n.Body, "\n", "\n   ")
		item := fmt.Sprintf("%d. ", i+1)
		if n.Where != "" {
			item += "[" + n.Where + "] "
		}
		lines = append(lines, item+body)
	}
	return strings.Join(lines, "\n")
}

func pickTabID(app *state.App, taskID string) string {
	if app == nil {
		return ""
	}
	for _, t := range app.Tabs.Peek()[taskID] {
		if t.Kind == "engine" {
			return t.ID
		}
	}
	for _, t := range app.Tabs.Peek()[taskID] {
		return t.ID
	}
	return ""
}

type notesBarState struct {
	app     *state.App
	ctx     *ui.Context
	taskID  string
	path    string
	key     string
	store   *noteStore
	rev     *ui.Signal[int]
	open    *ui.Signal[bool]
	where   *ui.Signal[string]
	body    *ui.Signal[string]
	status  *ui.Signal[string]
	editing string
	sending bool
	alive   bool
}

func notesBar(app *state.App, ctx *ui.Context, taskID, path string) {
	st := &notesBarState{
		app:    app,
		ctx:    ctx,
		taskID: taskID,
		path:   path,
		key:    noteKey(taskID, path),
		store:  storeFor(app),
		rev:    ui.NewSignal(0),
		open:   ui.NewSignal(false),
		where:  ui.NewSignal(""),
		body:   ui.NewSignal(""),
		status: ui.NewSignal(""),
		alive:  true,
	}
	ui.OnCleanup(func() { st.alive = false })
	st.render()
}

func (st *notesBarState) notes() []artifactNote {
	return st.store.list(st.key)
}

func (st *notesBarState) countLabel() string {
	n := len(st.notes())
	if n == 0 {
		return tr("artifactNotes.title")
	}
	if n == 1 {
		return tr("artifactNotes.countOne")
	}
	return fill(tr("artifactNotes.count"), "count", strconv.Itoa(n))
}

func (st *notesBarState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (st *notesBarState) save() bool {
	st.body.Get()
	if st.editing != "" {
		if !st.store.edit(st.key, st.editing, st.where.Peek(), st.body.Peek()) {
			return false
		}
		st.editing = ""
	} else {
		if !st.store.add(st.key, st.where.Peek(), st.body.Peek()) {
			return false
		}
	}
	st.where.Set("")
	st.body.Set("")
	st.status.Set("")
	st.bump()
	return true
}

func (st *notesBarState) send() {
	if st.sending {
		return
	}
	list := st.notes()
	if len(list) == 0 {
		return
	}
	tabID := pickTabID(st.app, st.taskID)
	message := reviewMessage(st.path, list)
	if tabID == "" {
		st.status.Set(tr("artifactNotes.noSession"))
		return
	}
	st.sending = true
	st.status.Set(tr("artifactNotes.sending"))
	st.bump()
	goAsync(func() {
		var reply struct {
			Delivered bool   `json:"delivered"`
			Queued    bool   `json:"queued"`
			Reason    string `json:"reason"`
		}
		err := doRequest(st.app, "tab.send", map[string]any{
			"taskId": st.taskID,
			"tabId":  tabID,
			"prompt": message,
			"aside":  true,
		}, &reply)
		postToUI(st.app, func() {
			if !st.alive {
				return
			}
			st.sending = false
			if err != nil {
				st.status.Set(fill(tr("artifact.failed"), "error", errorDetail(err)))
				st.bump()
				return
			}
			if !reply.Delivered && !reply.Queued {
				st.status.Set(tr("artifactNotes.noSession"))
				st.bump()
				return
			}
			st.store.clear(st.key)
			st.editing = ""
			st.where.Set("")
			st.body.Set("")
			msg := tr("artifactNotes.sentOne")
			if len(list) != 1 {
				msg = fill(tr("artifactNotes.sent"), "count", strconv.Itoa(len(list)))
			}
			st.status.Set(msg)
			st.bump()
		})
	})
}

func (st *notesBarState) render() {
	app := st.app
	sz := kit.Type(app)
	ui.Column().Style(
		s.Width(s.Fill), s.NoShrink(true), s.MaxHeight(s.Percent(50)),
		s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(34), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
		).Children(func() {
			hovered := ui.NewSignal(false)
			open := func() bool { st.rev.Get(); return st.open.Get() }
			btn := ui.ButtonBase().Key("artifact-notes-toggle").Role(ui.RoleButton).
				Label(func() string { st.rev.Get(); return st.countLabel() }).
				Expanded(open).
				OnHover(hovered.Set).
				OnClick(func() { st.open.Set(!st.open.Peek()) }).
				Style(s.Grow(1), s.Height(28), s.Gap(8), s.Align(s.Center), s.Cursor(s.CursorPointer), s.Radius(8))
			btn.Children(func() {
				chev := func(name string) {
					icons.Icon(name).Style(s.Width(12), s.Height(12), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}
				ui.Show(func() bool { st.rev.Get(); return st.open.Get() },
					func() { chev("chevron-down") },
					func() { chev("chevron-right") })
				ui.Text(func() string { st.rev.Get(); return st.countLabel() }).Style(s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
			ui.Show(func() bool { st.rev.Get(); return len(st.notes()) > 0 }, func() {
				ui.Button(func() string {
					st.rev.Get()
					if st.sending {
						return tr("artifactNotes.sending")
					}
					return tr("artifactNotes.send")
				}).Key("artifact-notes-send").
					Disabled(func() bool { st.rev.Get(); return st.sending }).
					OnClick(st.send).
					Style(buttonStyle(app, 26)...)
			}, func() {})
		})
		ui.Show(func() bool { st.rev.Get(); return st.status.Get() != "" }, func() {
			ui.Text(func() string { st.rev.Get(); return st.status.Get() }).Style(
				s.FontSize(sz.Meta), s.Padding(0, 12, 6, 12),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.open.Get() }, func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.Padding(0, 12, 10, 12), s.Gap(8)).Children(func() {
				ui.Show(func() bool { st.rev.Get(); return len(st.notes()) > 0 }, func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
						ui.For(func() []artifactNote { st.rev.Get(); return st.notes() },
							func(n artifactNote) string { return n.ID }, func(n artifactNote) {
								note := n
								ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
									text := note.Body
									if note.Where != "" {
										text = "[" + note.Where + "] " + text
									}
									ui.Text(text).Style(
										s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
										s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
									)
									ui.Button(trPeek("artifactNotes.edit")).Key("artifact-note-edit:" + note.ID).
										OnClick(func() {
											st.editing = note.ID
											st.where.Set(note.Where)
											st.body.Set(note.Body)
											st.bump()
										}).Style(linkButtonStyle(app, sz)...)
									ui.Button(trPeek("artifactNotes.drop")).Key("artifact-note-drop:" + note.ID).
										OnClick(func() {
											st.store.drop(st.key, note.ID)
											if st.editing == note.ID {
												st.editing = ""
												st.where.Set("")
												st.body.Set("")
											}
											st.bump()
										}).Style(linkButtonStyle(app, sz)...)
								})
							})
					})
				}, func() {})
				ui.TextInput(st.where).
					Placeholder(func() string { return tr("artifactNotes.where") }).
					Label(func() string { return tr("artifactNotes.where") }).
					Key("artifact-note-where").
					Style(inputStyle(app, sz)...)
				ui.TextArea(st.body).
					Lines(2, 6).
					Placeholder(func() string { return tr("artifactNotes.body") }).
					OnTextKey(func(k ui.TextKey) bool {
						if k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) {
							st.save()
							return true
						}
						return false
					}).
					Label(func() string { return tr("artifactNotes.body") }).
					Key("artifact-note-body").
					Style(inputStyle(app, sz)...)
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					label := func() string {
						st.rev.Get()
						if st.editing != "" {
							return tr("artifactNotes.save")
						}
						return tr("artifactNotes.add")
					}
					ui.Button(label).Key("artifact-note-save").
						Disabled(func() bool { return strings.TrimSpace(st.body.Get()) == "" }).
						OnClick(func() { st.save() }).
						Style(buttonStyle(app, 26)...)
					ui.Show(func() bool { st.rev.Get(); return st.editing != "" }, func() {
						ui.Button(trPeek("artifactNotes.cancel")).Key("artifact-note-cancel").
							OnClick(func() {
								st.editing = ""
								st.where.Set("")
								st.body.Set("")
								st.bump()
							}).Style(buttonStyle(app, 26)...)
					}, func() {})
					ui.Show(func() bool { st.rev.Get(); return len(st.notes()) > 0 }, func() {
						ui.Box().Style(s.Grow(1))
						ui.Button(trPeek("artifactNotes.clear")).Key("artifact-note-clear").
							OnClick(func() {
								st.store.clear(st.key)
								st.editing = ""
								st.where.Set("")
								st.body.Set("")
								st.bump()
							}).Style(linkButtonStyle(app, sz)...)
					}, func() {})
				})
			})
		}, func() {})
	})
}
