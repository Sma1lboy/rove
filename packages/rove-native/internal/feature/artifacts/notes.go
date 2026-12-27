package artifacts

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"

	"rove-native/internal/state"
)

type artifactNote struct {
	ID    string `json:"id"`
	Where string `json:"where"`
	Body  string `json:"body"`
}

// noteDraft is what is typed in the two fields and not yet added or saved.
type noteDraft struct {
	Where string `json:"where"`
	Body  string `json:"body"`
}

type persistedNotes struct {
	Version int                       `json:"version"`
	Seq     int                       `json:"seq"`
	Notes   map[string][]artifactNote `json:"notes"`
	Drafts  map[string]noteDraft      `json:"drafts,omitempty"`
	Editing map[string]string         `json:"editing,omitempty"`
}

type noteStore struct {
	mu     sync.Mutex
	path   string
	notes  map[string][]artifactNote
	drafts map[string]noteDraft // by note key + "\x00" + note ID ("" for a new note)
	edits  map[string]string    // note key -> ID of the note being edited
	seq    int
	loaded bool
}

var noteStores sync.Map

func storeFor(app *state.App) *noteStore {
	if v, ok := noteStores.Load(app); ok {
		return v.(*noteStore)
	}
	st := &noteStore{notes: map[string][]artifactNote{}, drafts: map[string]noteDraft{}, edits: map[string]string{}}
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
	if saved.Drafts != nil {
		st.drafts = saved.Drafts
	}
	if saved.Editing != nil {
		st.edits = saved.Editing
	}
	st.seq = saved.Seq
}

func (st *noteStore) saveLocked() {
	if st.path == "" {
		return
	}
	data, err := json.Marshal(persistedNotes{Version: 1, Seq: st.seq, Notes: st.notes, Drafts: st.drafts, Editing: st.edits})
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
	delete(st.drafts, key+"\x00"+id)
	if st.edits[key] == id {
		delete(st.edits, key)
	}
	st.saveLocked()
}

func (st *noteStore) clear(key string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.forgetEditsLocked(key, st.notes[key])
	delete(st.notes, key)
	st.saveLocked()
}

// sent removes the notes that went out, unchanged; one added or edited while
// the send was on its way stays.
func (st *noteStore) sent(key string, gone []artifactNote) {
	st.mu.Lock()
	defer st.mu.Unlock()
	out := slices.DeleteFunc(slices.Clone(st.notes[key]), func(n artifactNote) bool { return slices.Contains(gone, n) })
	st.forgetEditsLocked(key, slices.DeleteFunc(slices.Clone(gone), func(n artifactNote) bool { return slices.Contains(out, n) }))
	st.notes[key] = out
	st.saveLocked()
}

func (st *noteStore) forgetEditsLocked(key string, notes []artifactNote) {
	for _, n := range notes {
		delete(st.drafts, key+"\x00"+n.ID)
		if st.edits[key] == n.ID {
			delete(st.edits, key)
		}
	}
}

func (st *noteStore) draft(key, id string) (noteDraft, bool) {
	st.mu.Lock()
	defer st.mu.Unlock()
	d, ok := st.drafts[key+"\x00"+id]
	return d, ok
}

// setDraft keeps d, or forgets the draft when d is nil.
func (st *noteStore) setDraft(key, id string, d *noteDraft) {
	st.mu.Lock()
	defer st.mu.Unlock()
	k := key + "\x00" + id
	if d == nil {
		if _, ok := st.drafts[k]; !ok {
			return
		}
		delete(st.drafts, k)
	} else {
		st.drafts[k] = *d
	}
	st.saveLocked()
}

func (st *noteStore) editing(key string) string {
	st.mu.Lock()
	defer st.mu.Unlock()
	return st.edits[key]
}

func (st *noteStore) setEditing(key, id string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	if id == "" {
		delete(st.edits, key)
	} else {
		st.edits[key] = id
	}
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

// pickTabID is the agent tab being looked at, else the task's first.
func pickTabID(app *state.App, taskID, current string) string {
	if app == nil {
		return ""
	}
	for _, t := range app.Tabs.Peek()[taskID] {
		if t.ID == current && t.Kind == "engine" {
			return t.ID
		}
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
