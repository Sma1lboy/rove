package sessions

import (
	"encoding/json"
	"log"
	"maps"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/egoist/mygo/ui"
)

type railFileState struct {
	Sort              SortMode  `json:"sort,omitempty"`
	Group             GroupMode `json:"group,omitempty"`
	CollapsedProjects []string  `json:"collapsedProjects,omitempty"`
	FoldedTasks       []string  `json:"foldedTasks,omitempty"`
}

var railFileMu sync.Mutex

func railFilePath() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_UI_STATE"); path != "" {
		return path + ".rail.json", nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "rail.json"), nil
}

func loadRailFile() railFileState {
	path, err := railFilePath()
	if err != nil {
		return railFileState{}
	}
	railFileMu.Lock()
	defer railFileMu.Unlock()
	data, err := os.ReadFile(path)
	if err != nil {
		return railFileState{}
	}
	var st railFileState
	if json.Unmarshal(data, &st) != nil {
		return railFileState{}
	}
	return st
}

func updateRailFile(fn func(*railFileState)) {
	path, err := railFilePath()
	if err != nil {
		log.Printf("[rove-native] rail state path: %v", err)
		return
	}
	railFileMu.Lock()
	defer railFileMu.Unlock()
	st := railFileState{}
	if data, err := os.ReadFile(path); err == nil {
		if json.Unmarshal(data, &st) != nil {
			st = railFileState{}
		}
	}
	fn(&st)
	data, err := json.Marshal(st)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		log.Printf("[rove-native] rail state dir: %v", err)
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] rail state save: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[rove-native] rail state save: %v", err)
	}
}

func decodeCollapsed(st railFileState) map[string]bool {
	m := map[string]bool{}
	for _, key := range st.CollapsedProjects {
		if key != "" {
			m[key] = true
		}
	}
	for _, id := range st.FoldedTasks {
		if id != "" {
			m[FoldKey(id)] = true
		}
	}
	return m
}

func encodeCollapsed(m map[string]bool, st *railFileState) {
	var projects, folded []string
	for key, on := range m {
		if !on || key == "" {
			continue
		}
		if strings.HasPrefix(key, "t:") {
			folded = append(folded, strings.TrimPrefix(key, "t:"))
		} else {
			projects = append(projects, key)
		}
	}
	sort.Strings(projects)
	sort.Strings(folded)
	st.CollapsedProjects = projects
	st.FoldedTasks = folded
}

func watchCollapsed(collapsed *ui.Signal[map[string]bool]) {
	last := maps.Clone(collapsed.Peek())
	ui.WatchFunc(func() map[string]bool { return collapsed.Get() }, func(m, _ map[string]bool) {
		if maps.Equal(m, last) {
			return
		}
		last = maps.Clone(m)
		updateRailFile(func(st *railFileState) {
			encodeCollapsed(m, st)
		})
	}, maps.Equal)
}
