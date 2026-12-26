package files

import (
	"fmt"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const (
	overlapPage  = 4
	overlapLimit = 12
)

type overlapCacheRow struct {
	Files []diffFileRow
}

type overlapMatch struct {
	Task  bridge.TaskRow
	Here  diffFileRow
	There diffFileRow
}

func overlapAvailable(r bridge.TaskRow) bool {
	return !r.NoProject && !r.Archived && !r.Deleting
}

func overlapPeers(tasks []bridge.TaskRow, cur bridge.TaskRow) []bridge.TaskRow {
	if !overlapAvailable(cur) {
		return nil
	}
	var out []bridge.TaskRow
	for _, row := range tasks {
		if row.ID == cur.ID || !overlapAvailable(row) {
			continue
		}
		same := false
		if cur.RepoID != "" && row.RepoID != "" {
			same = cur.RepoID == row.RepoID
		} else if cur.Repo != "" {
			same = cur.Repo == row.Repo
		}
		if same {
			out = append(out, row)
		}
	}
	return out
}

func (m *Model) currentTask(id string) (bridge.TaskRow, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func overlapKey(peers []bridge.TaskRow, cur bridge.TaskRow, sig string, offset int) string {
	ids := ""
	for _, p := range peers {
		ids += p.ID + ":" + p.Branch + ":"
	}
	return fmt.Sprintf("%s|%s|%s|%d", cur.ID, cur.Branch, ids, offset) + "|" + sig
}

func (m *Model) ensureOverlap(s *session) {
	if !s.diffLoaded || s.overlapBusy {
		return
	}
	cur, ok := m.currentTask(s.id)
	if !ok {
		return
	}
	peers := overlapPeers(m.app.Tasks.Peek(), cur)
	s.overlapPeers = len(peers)
	if len(peers) == 0 {
		if !s.overlapLoaded {
			s.overlapLoaded = true
			m.bump(s)
		}
		return
	}
	if s.overlapOffset >= len(peers) {
		s.overlapOffset = 0
	}
	key := overlapKey(peers, cur, s.diffSig, s.overlapOffset)
	if s.overlapLoaded && s.overlapSig == key {
		return
	}
	s.overlapBusy = true
	s.overlapSig = key
	start := s.overlapOffset
	end := start + overlapPage
	if end > len(peers) {
		end = len(peers)
	}
	page := peers[start:end]
	mine := map[string]diffFileRow{}
	for _, row := range s.diffRows {
		mine[row.Path] = row
	}
	cached := map[string]overlapCacheRow{}
	for k, v := range m.overlapCache {
		cached[k] = v
	}
	offset := s.overlapOffset
	m.async(func() error {
		var matches []overlapMatch
		fetched := map[string]overlapCacheRow{}
		count := 0
		failed := 0
		for _, task := range page {
			rows, ok := cached[task.ID]
			if !ok {
				var reply diffFilesReply
				if err := m.do("diff.files", map[string]any{"taskId": task.ID}, &reply); err != nil {
					failed++
					continue
				}
				rows = overlapCacheRow{Files: reply.Files}
				fetched[task.ID] = rows
			}
			for _, there := range rows.Files {
				here, ok := mine[there.Path]
				if !ok {
					continue
				}
				count++
				if len(matches) < overlapLimit {
					matches = append(matches, overlapMatch{Task: task, Here: here, There: there})
				}
			}
		}
		m.dispatch(func() {
			if s.overlapOffset != offset {
				s.overlapBusy = false
				return
			}
			for k, v := range fetched {
				m.overlapCache[k] = v
			}
			s.overlapBusy = false
			s.overlapLoaded = true
			s.overlapMatches = matches
			s.overlapCount = count
			s.overlapFailed = failed
			s.overlapErr = false
			m.bump(s)
		})
		return nil
	}, func(err error) {
		if s.overlapOffset != offset {
			s.overlapBusy = false
			return
		}
		s.overlapBusy = false
		s.overlapLoaded = true
		s.overlapErr = true
		m.bump(s)
	})
}

func (m *Model) refreshOverlap(s *session) {
	m.overlapCache = map[string]overlapCacheRow{}
	s.overlapLoaded = false
	s.overlapSig = ""
	s.overlapMatches = nil
	s.overlapCount = 0
	s.overlapFailed = 0
	s.overlapErr = false
	m.bump(s)
	m.ensureOverlap(s)
}

func (m *Model) pageOverlap(s *session) {
	cur, ok := m.currentTask(s.id)
	if !ok {
		return
	}
	peers := overlapPeers(m.app.Tasks.Peek(), cur)
	s.overlapOffset += overlapPage
	if s.overlapOffset >= len(peers) {
		s.overlapOffset = 0
	}
	s.overlapLoaded = false
	s.overlapMatches = nil
	s.overlapCount = 0
	m.bump(s)
	m.ensureOverlap(s)
}

func overlapState(row diffFileRow) string {
	if row.Status == "U" {
		return i18n.Peek("files.overlapUnmerged")
	}
	if row.Committed != nil {
		return i18n.Peek("files.overlapBoth")
	}
	if row.Scope == "branch" {
		return i18n.Peek("files.overlapCommitted")
	}
	return i18n.Peek("files.overlapLocal")
}

func (m *Model) openOverlap(s *session, mt overlapMatch) {
	m.app.Selected.Set(mt.Task.ID)
	ts := m.session(mt.Task.ID)
	if mt.There.Scope == "branch" {
		ts.scope.Set(scopeCommitted)
	} else {
		ts.scope.Set(scopeWorking)
	}
	ts.overlapSig = ""
	m.bump(ts)
}
