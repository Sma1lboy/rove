package files

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"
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

const pickedKept = 200

func (m *Model) loadPicked(path string) {
	m.pickedFile = path
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	kept := map[string]string{}
	if err := json.Unmarshal(data, &kept); err != nil {
		log.Printf("[rove-native] picked encodings unreadable: %v", err)
		return
	}
	for key, v := range kept {
		if slices.Contains(pickedEncodings, v) {
			m.picked[key] = v
		}
	}
}

func (m *Model) keepPicked(latest string) {
	for key := range m.picked {
		if len(m.picked) <= pickedKept {
			break
		}
		if key != latest {
			delete(m.picked, key)
		}
	}
	if m.pickedFile == "" {
		return
	}
	data, err := json.Marshal(m.picked)
	if err == nil {
		err = os.MkdirAll(filepath.Dir(m.pickedFile), 0o755)
	}
	if err == nil {
		err = os.WriteFile(m.pickedFile, data, 0o600)
	}
	if err != nil {
		log.Printf("[rove-native] keep picked encodings: %v", err)
	}
}
