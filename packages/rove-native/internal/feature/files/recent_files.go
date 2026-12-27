package files

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"

	"github.com/egoist/mygo/ui/editor"
)

const (
	recentSessions = 50
	recentFiles    = 20
	expandedKept   = 300
)

type recentOf struct {
	Task     string   `json:"task"`
	Files    []string `json:"files"`
	Expanded []string `json:"expanded,omitempty"`
}

func (m *Model) loadRecent(path string) {
	m.recentFile = path
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	if err := json.Unmarshal(data, &m.recent); err != nil {
		log.Printf("[rove-native] recent files unreadable: %v", err)
		m.recent = nil
	}
}

func (m *Model) recentFor(task string) recentOf {
	for _, r := range m.recent {
		if r.Task == task {
			return r
		}
	}
	return recentOf{Task: task}
}

func (m *Model) rememberFile(sess *session, p string) {
	if p == "" {
		return
	}
	kept := []string{p}
	for _, other := range sess.recent {
		if other != p && len(kept) < recentFiles {
			kept = append(kept, other)
		}
	}
	sess.recent = kept
	m.keepSession(sess)
}

func (m *Model) keepSession(sess *session) {
	var open []string
	for dir, on := range sess.expanded {
		if on {
			open = append(open, dir)
		}
	}
	slices.Sort(open)
	entry := recentOf{Task: sess.id, Files: sess.recent, Expanded: open[:min(len(open), expandedKept)]}
	if len(entry.Files) == 0 && len(entry.Expanded) == 0 && len(m.recentFor(sess.id).Expanded) == 0 {
		return
	}
	rest := slices.DeleteFunc(m.recent, func(r recentOf) bool { return r.Task == sess.id })
	m.recent = append([]recentOf{entry}, rest[:min(len(rest), recentSessions-1)]...)
	if m.recentFile == "" {
		return
	}
	data, err := json.Marshal(m.recent)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(m.recentFile), 0o755)
	}
	if err == nil {
		err = os.WriteFile(m.recentFile, data, 0o600)
	}
	if err != nil {
		log.Printf("[rove-native] keep recent files: %v", err)
	}
}

const (
	pickedKept = 200
	modesKept  = 50
)

func loadKeyed[V any](path, what string) map[string]V {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	kept := map[string]V{}
	if err := json.Unmarshal(data, &kept); err != nil {
		log.Printf("[rove-native] %s unreadable: %v", what, err)
		return nil
	}
	return kept
}

func keepKeyed[V any](path, what string, kept map[string]V, limit int, latest string) {
	for key := range kept {
		if len(kept) <= limit {
			break
		}
		if key != latest {
			delete(kept, key)
		}
	}
	if path == "" {
		return
	}
	data, err := json.Marshal(kept)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(path), 0o755)
	}
	if err == nil {
		err = os.WriteFile(path, data, 0o600)
	}
	if err != nil {
		log.Printf("[rove-native] keep %s: %v", what, err)
	}
}

func (m *Model) loadPicked(dir string) {
	m.pickedFile = filepath.Join(dir, "file-encodings.json")
	for key, v := range loadKeyed[string](m.pickedFile, "picked encodings") {
		if slices.Contains(pickedEncodings, v) {
			m.picked[key] = v
		}
	}
	m.placesFile = filepath.Join(dir, "file-places.json")
	for key, v := range loadKeyed[int](m.placesFile, "file places") {
		m.places[key] = v
	}
	m.modesFile = filepath.Join(dir, "file-modes.json")
	for key, v := range loadKeyed[int](m.modesFile, "file view modes") {
		if v == modeSource || v == modeEdit {
			m.modes[key] = v
		}
	}
}

func (m *Model) keepPicked(latest string) {
	keepKeyed(m.pickedFile, "picked encodings", m.picked, pickedKept, latest)
}

func (m *Model) keepMode(key string, mode int) {
	if mode == modeSource || mode == modeEdit {
		m.modes[key] = mode
	} else {
		delete(m.modes, key)
	}
	keepKeyed(m.modesFile, "file view modes", m.modes, modesKept, key)
}

const placesKept = 50

func (m *Model) keepPlace(s *session, c *fileContent) {
	if c.editor == nil || !c.ready || c.placeLine > 0 || (c.kind == contentMarkdown && c.mode == modePreview) {
		return
	}
	first, last := c.editor.VisibleLines()
	key := m.fileDraftKey(s, c)
	if first > 0 {
		m.places[key] = (first + last) / 2
	} else if _, ok := m.places[key]; ok {
		delete(m.places, key)
	} else {
		return
	}
	keepKeyed(m.placesFile, "file places", m.places, placesKept, key)
}

func (m *Model) applyPlace(c *fileContent) {
	if c.placeLine <= 0 || !c.ready || c.editor == nil {
		return
	}
	line := c.placeLine
	c.placeLine = 0
	if c.revealLine <= 0 && !(c.kind == contentMarkdown && c.mode == modePreview) {
		c.editor.GoTo(editor.Pos{Line: line})
	}
}
