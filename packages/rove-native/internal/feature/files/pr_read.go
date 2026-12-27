package files

import (
	"encoding/json"
	"time"

	"rove-native/internal/bridge"
)

const prReadEvery = 30 * time.Second

func (m *Model) readPR(s *session) {
	t, ok := m.currentTask(s.id)
	if !ok || !prAsksForPR(t) || s.prReading {
		return
	}
	if s.prReadBranch == t.Branch && time.Since(s.prReadAt) < prReadEvery {
		return
	}
	s.prReading = true
	id, branch := s.id, t.Branch
	var reply struct {
		PR json.RawMessage `json:"pr"`
	}
	m.async(func() error {
		return m.do("pr.check", map[string]any{"taskId": id, "branch": branch}, &reply)
	}, func(err error) {
		s.prReading = false
		s.prReadBranch, s.prReadAt = branch, time.Now()
		s.prNone = err != nil || len(reply.PR) == 0 || string(reply.PR) == "null"
		m.bump(s)
	})
}

func (s *session) prActions(t bridge.TaskRow) []prAction {
	all := prActionsFor(t)
	if !prAsksForPR(t) || (s.prNone && s.prReadBranch == t.Branch) {
		return all
	}
	out := all[:0]
	for _, a := range all {
		if a.kind != "createPR" && a.kind != "land" {
			out = append(out, a)
		}
	}
	return out
}
