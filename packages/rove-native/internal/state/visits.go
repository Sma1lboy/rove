package state

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"
	"time"
)

type Visit struct {
	TaskID string  `json:"taskId"`
	TabID  string  `json:"tabId"`
	At     float64 `json:"at"`
}

const visitsKept = 50

func loadVisits(dir string) []Visit {
	if dir == "" {
		return nil
	}
	data, err := os.ReadFile(filepath.Join(dir, "visits.json"))
	if err != nil {
		return nil
	}
	var out []Visit
	if json.Unmarshal(data, &out) != nil {
		return nil
	}
	return out
}

func (a *App) recordVisit(taskID, tabID string) {
	if taskID == "" {
		return
	}
	next := []Visit{{TaskID: taskID, TabID: tabID, At: float64(time.Now().UnixMilli())}}
	for _, v := range a.Visits.Peek() {
		if v.TaskID == taskID && (v.TabID == tabID || v.TabID == "" || tabID == "") {
			continue
		}
		next = append(next, v)
	}
	next = next[:min(len(next), visitsKept)]
	a.Visits.Set(next)
	if a.StateDir == "" {
		return
	}
	data, err := json.Marshal(slices.Clone(next))
	if err != nil {
		return
	}
	a.visitsMu.Lock()
	defer a.visitsMu.Unlock()
	if err := os.WriteFile(filepath.Join(a.StateDir, "visits.json"), data, 0o600); err != nil {
		log.Printf("[rove-native] visits: %v", err)
	}
}
