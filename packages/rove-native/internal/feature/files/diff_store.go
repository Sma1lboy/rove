package files

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"
)

const maxSavedDrafts = 100

type diffUI struct {
	cursor  diffCursor
	keys    ui.Element
	search  ui.Element
	heights map[string]float32
	fates   map[string]noteFateKind
	fateKey string
	fateAsk bool
	overlap overlapSnap
	ticking bool
}

type savedDraft struct {
	Key    string  `json:"key"`
	TaskID string  `json:"taskId"`
	Path   string  `json:"filePath"`
	Start  int     `json:"startLine,omitempty"`
	Line   int     `json:"line"`
	NoteID string  `json:"noteId,omitempty"`
	From   string  `json:"from"`
	Text   string  `json:"text"`
	Code   string  `json:"code,omitempty"`
	Before *string `json:"before,omitempty"`
	Alone  bool    `json:"alone,omitempty"`
	First  int     `json:"firstLine,omitempty"`
	Closed bool    `json:"closed,omitempty"`
}

type diffSaved struct {
	IgnoreWs bool                         `json:"ignoreWs,omitempty"`
	Marks    map[string]map[string]string `json:"marks,omitempty"`
	Base     map[string]string            `json:"base,omitempty"`
	Drafts   []savedDraft                 `json:"drafts,omitempty"`
}

func (m *Model) savedPath() string {
	if m.app == nil {
		return ""
	}
	dir := m.app.StateDir
	if dir == "" {
		dir = m.dataDir
	}
	if dir == "" {
		return ""
	}
	return filepath.Join(dir, "diff-review.json")
}

func (m *Model) restoreSaved() {
	m.saved = diffSaved{}
	if path := m.savedPath(); path != "" {
		if data, err := os.ReadFile(path); err == nil {
			if err := json.Unmarshal(data, &m.saved); err != nil {
				log.Printf("[rove-native] diff review state: %v", err)
				m.saved = diffSaved{}
			}
		}
	}
	if m.saved.Marks == nil {
		m.saved.Marks = map[string]map[string]string{}
	}
	if m.saved.Base == nil {
		m.saved.Base = map[string]string{}
	}
	for _, d := range m.saved.Drafts {
		if n, err := strconv.Atoi(strings.TrimPrefix(d.Key, "d")); err == nil && n > m.draftSeq {
			m.draftSeq = n
		}
		m.noteDrafts[m.draftKey(d.TaskID, d.Key)] = &noteDraft{
			id: d.Key, taskID: d.TaskID, path: d.Path, start: d.Start, line: d.Line, noteID: d.NoteID,
			from: d.From, body: ui.NewSignal(d.Text), closed: d.Closed,
			code: d.Code, before: d.Before, alone: d.Alone, firstLine: d.First,
		}
	}
}

func (m *Model) seedSession(s *session) {
	for path, mark := range m.saved.Marks[s.id] {
		s.marks[path] = mark
	}
	s.pickedBase = m.saved.Base[s.id]
	s.ws.Set(m.saved.IgnoreWs)
}

func (m *Model) persist(s *session) {
	if len(s.marks) == 0 {
		delete(m.saved.Marks, s.id)
	} else {
		m.saved.Marks[s.id] = s.marks
	}
	if s.pickedBase == "" {
		delete(m.saved.Base, s.id)
	} else {
		m.saved.Base[s.id] = s.pickedBase
	}
	m.persistDrafts()
}

func (m *Model) persistDrafts() {
	path := m.savedPath()
	if path == "" {
		return
	}
	var kept []savedDraft
	for _, d := range m.noteDrafts {
		if !d.touched() {
			continue
		}
		kept = append(kept, savedDraft{
			Key: d.id, TaskID: d.taskID, Path: d.path, Start: d.start, Line: d.line, NoteID: d.noteID,
			From: d.from, Text: d.body.Peek(), Code: d.code, Before: d.before, Alone: d.alone, First: d.firstLine, Closed: d.closed,
		})
	}
	slices.SortFunc(kept, func(a, b savedDraft) int { return strings.Compare(a.Key, b.Key) })
	if len(kept) > maxSavedDrafts {
		kept = kept[len(kept)-maxSavedDrafts:]
	}
	m.saved.Drafts = kept
	data, err := json.Marshal(m.saved)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		log.Printf("[rove-native] diff review state: %v", err)
		return
	}
	if err := os.WriteFile(path+".tmp", data, 0o600); err != nil {
		log.Printf("[rove-native] diff review state: %v", err)
		return
	}
	if err := os.Rename(path+".tmp", path); err != nil {
		log.Printf("[rove-native] diff review state: %v", err)
	}
}

func (m *Model) setIgnoreWs(on bool) {
	m.saved.IgnoreWs = on
	for _, s := range m.sessions {
		s.ws.Set(on)
	}
	m.persistDrafts()
}
