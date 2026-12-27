package newsession

import (
	"encoding/json"
	"log"
	"maps"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type persisted struct {
	Draft           string                `json:"draft"`
	Worktree        *bool                 `json:"worktree,omitempty"`
	PreferredEngine string                `json:"preferredEngine,omitempty"`
	EngineSets      map[string]enginePins `json:"engineSets,omitempty"`
	AutoMachine     *bool                 `json:"autoMachine,omitempty"`
	Attachments     []attachment          `json:"attachments,omitempty"`
	// Engines is the last engines.list, so the chip names its engine before the next one answers.
	Engines []engineRow `json:"engines,omitempty"`
}

func defaultStateFile() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_NEW_SESSION_STATE"); path != "" {
		return path, nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "new-session.json"), nil
}

var stateFileMu sync.Mutex

func newStateFile() (string, error) {
	stateFileMu.Lock()
	defer stateFileMu.Unlock()
	return stateFile()
}

var stateFile = defaultStateFile

var persistMu sync.Mutex

func loadPersisted() persisted {
	out := persisted{}
	path, err := newStateFile()
	if err != nil {
		return out
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	if json.Unmarshal(data, &out) != nil {
		return persisted{}
	}
	return out
}

func writePersisted(p persisted) {
	path, err := newStateFile()
	if err != nil {
		log.Printf("[rove-native] new-session state path: %v", err)
		return
	}
	data, err := json.Marshal(p)
	if err != nil {
		return
	}
	persistMu.Lock()
	defer persistMu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		log.Printf("[rove-native] new-session state dir: %v", err)
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] new-session state save: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[rove-native] new-session state rename: %v", err)
	}
}

func (s *session) snapshotPersisted() persisted {
	wt := s.worktree.Peek()
	auto := s.autoMachine.Peek()
	return persisted{
		Draft:           s.prompt.Peek(),
		Worktree:        &wt,
		PreferredEngine: s.preferred.Peek(),
		EngineSets:      maps.Clone(s.savedSets),
		AutoMachine:     &auto,
		Attachments:     slicesClone(s.attachments.Peek()),
		Engines:         s.engines.Peek(),
	}
}

func (s *session) save() {
	writePersisted(s.snapshotPersisted())
}

func (s *session) markDirty() {
	s.saveDirty = true
	if s.saveCancel != nil {
		s.saveCancel()
	}
	if s.ctx != nil {
		s.saveCancel = s.ctx.After(300*time.Millisecond, func() {
			s.saveCancel = nil
			if s.saveDirty {
				s.saveDirty = false
				s.save()
			}
		})
	}
}

func (s *session) flushSave() {
	if s.saveCancel != nil {
		s.saveCancel()
		s.saveCancel = nil
	}
	if s.saveDirty {
		s.saveDirty = false
		s.save()
	}
}
