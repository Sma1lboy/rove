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
)

type recentOf struct {
	Task  string   `json:"task"`
	Files []string `json:"files"`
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

func (m *Model) recentFor(task string) []string {
	for _, r := range m.recent {
		if r.Task == task {
			return r.Files
		}
	}
	return nil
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
	rest := slices.DeleteFunc(m.recent, func(r recentOf) bool { return r.Task == sess.id })
	m.recent = append([]recentOf{{Task: sess.id, Files: kept}}, rest[:min(len(rest), recentSessions-1)]...)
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
