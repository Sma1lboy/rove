package files

import (
	"bytes"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"time"

	"rove-native/internal/state"
)

const draftWriteAfter = 500 * time.Millisecond

type storedDraft struct {
	Text     string `json:"text"`
	Rev      string `json:"rev"`
	Kept     string `json:"kept,omitempty"`
	Encoding string `json:"encoding,omitempty"`
}

func userDataDir(app *state.App) string {
	if app.StateDir != "" {
		return app.StateDir
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "rove-native")
}

func (m *Model) loadDrafts(path string) {
	m.draftsFile = path
	if path == "" {
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	var stored map[string]storedDraft
	if err := json.Unmarshal(data, &stored); err != nil {
		log.Printf("[rove-native] file drafts unreadable, set aside: %v", err)
		_ = os.Rename(path, path+".unreadable")
		return
	}
	for key, d := range stored {
		m.fileDrafts[key] = &fileDraft{text: d.Text, rev: d.Rev, kept: d.Kept, encoding: d.Encoding, held: true}
	}
	m.draftsOnDisk = data
}

func (m *Model) writeDrafts() {
	if m.draftsFile == "" {
		return
	}
	stored := make(map[string]storedDraft, len(m.fileDrafts))
	for key, d := range m.fileDrafts {
		stored[key] = storedDraft{Text: d.text, Rev: d.rev, Kept: d.kept, Encoding: d.encoding}
	}
	data, err := json.Marshal(stored)
	if err != nil || bytes.Equal(data, m.draftsOnDisk) {
		return
	}
	tmp := m.draftsFile + ".tmp"
	err = os.MkdirAll(filepath.Dir(m.draftsFile), 0o755)
	if err == nil {
		err = os.WriteFile(tmp, data, 0o600)
	}
	if err == nil {
		err = os.Rename(tmp, m.draftsFile)
	}
	if err != nil {
		log.Printf("[rove-native] keep file drafts: %v", err)
		return
	}
	m.draftsOnDisk = data
}

func (m *Model) dropFileDraft(key string) {
	if _, ok := m.fileDrafts[key]; !ok {
		return
	}
	delete(m.fileDrafts, key)
	m.writeDrafts()
}

func (m *Model) queueDraft(s *session, c *fileContent) {
	if c.draftTimer != nil {
		return
	}
	if m.ctx == nil {
		m.keepFileDraft(s, c)
		return
	}
	c.draftTimer = m.ctx.After(draftWriteAfter, func() {
		c.draftTimer = nil
		if s.content == c {
			m.keepFileDraft(s, c)
		}
	})
}

func (m *Model) stopDraftTimer(c *fileContent) {
	if c.draftTimer != nil {
		c.draftTimer()
		c.draftTimer = nil
	}
}

func (m *Model) keepOpenDrafts() {
	for _, s := range m.sessions {
		m.keepSession(s)
		c := s.content
		if c == nil {
			continue
		}
		m.keepPlace(s, c)
		if c.editor != nil && c.editor.Buffer.Modified() {
			m.keepFileDraft(s, c)
		}
	}
}
