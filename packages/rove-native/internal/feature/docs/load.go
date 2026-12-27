package docs

import (
	"errors"
	"time"

	"rove-native/internal/bridge"
)

func (m *Model) visibleList(taskID string) bool {
	return m.app.RightPanel.Peek() == "files" && m.app.Selected.Peek() == taskID && m.sectionTask == taskID
}

func (m *Model) wakeList(taskID string) {
	st := m.listFor(taskID)
	if !m.visibleList(taskID) {
		if st.timer != nil {
			st.timer.Stop()
			st.timer = nil
		}
		return
	}
	if !st.loaded && !st.loading {
		m.loadList(taskID, false)
	}
	m.scheduleList(taskID)
}

func (m *Model) scheduleList(taskID string) {
	st := m.listFor(taskID)
	if st.timer != nil {
		return
	}
	st.timer = time.AfterFunc(listPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			st.timer = nil
			if !m.visibleList(taskID) {
				return
			}
			m.loadList(taskID, false)
			m.scheduleList(taskID)
		})
	})
}

func notHere(err error) bool {
	var api *bridge.APIError
	if !errors.As(err, &api) {
		return false
	}
	switch api.Code {
	case "DOC_NO_PROJECT", "DOC_UNSUPPORTED", "UNKNOWN_OP", "UNKNOWN_VERB":
		return true
	}
	return false
}

func (m *Model) loadList(taskID string, force bool) {
	st := m.listFor(taskID)
	if st.loading {
		return
	}
	st.loading = true
	if !st.loaded {
		st.failed = false
		st.err = ""
	} else {
		st.stale = false
	}
	st.bump()
	go func() {
		list, err := fetchList(m.app, taskID)
		var history []ListedHistory
		var histErr error
		if err == nil {
			history, histErr = fetchHistoryAll(m.app, taskID)
		}
		m.app.Post(func() {
			st.loading = false
			if err != nil {
				if notHere(err) {
					st.notHere = true
					st.bump()
					return
				}
				st.err = docErrorText(err)
				if !st.loaded {
					st.failed = true
				} else {
					st.stale = true
				}
				st.bump()
				return
			}
			st.notHere = false
			st.failed = false
			st.err = ""
			st.stale = false
			st.loaded = true
			st.dir = list.Dir
			st.docs = list.Docs
			if histErr == nil {
				var deleted []ListedHistory
				for _, row := range history {
					if row.Deleted && row.Text != nil {
						deleted = append(deleted, row)
					}
				}
				st.deleted = deleted
			}
			st.bump()
		})
	}()
}

func (m *Model) entryVisible(e *docEntry) bool {
	return m.app.RightPanel.Peek() == "doc" && m.app.Selected.Peek() == e.taskID && m.active[e.taskID] == e.name
}

func (m *Model) loadHistory(e *docEntry, force bool) {
	h := e.history
	if h.loading {
		return
	}
	h.loading = true
	if !h.loaded {
		h.failed = false
		h.err = ""
	}
	e.bump()
	go func() {
		doc, err := fetchHistory(m.app, e.taskID, e.name)
		m.app.Post(func() {
			h.loading = false
			if err != nil {
				h.err = docErrorText(err)
				if !h.loaded {
					h.failed = true
				} else {
					h.stale = true
				}
				e.bump()
				return
			}
			h.loaded = true
			h.failed = false
			h.err = ""
			h.stale = false
			h.versions = doc.Versions
			e.bump()
		})
	}()
}

func (m *Model) scheduleHistory(e *docEntry) {
	h := e.history
	if h.timer != nil {
		return
	}
	h.timer = time.AfterFunc(historyPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			h.timer = nil
			if e.mode != "history" || !m.entryVisible(e) {
				return
			}
			m.loadHistory(e, false)
			m.scheduleHistory(e)
		})
	})
}

func (m *Model) loadFollows(e *docEntry, force bool) {
	f := e.follows
	if f.loading {
		return
	}
	f.loading = true
	e.bump()
	go func() {
		sessions, err := fetchFollows(m.app, e.taskID, e.name)
		m.app.Post(func() {
			f.loading = false
			if err != nil {
				f.err = docErrorText(err)
				if !f.loaded {
					f.failed = true
				}
				e.bump()
				return
			}
			f.loaded = true
			f.failed = false
			f.err = ""
			f.sessions = sessions
			e.bump()
		})
	}()
}

func (m *Model) scheduleFollows(e *docEntry) {
	f := e.follows
	if f.timer != nil {
		return
	}
	f.timer = time.AfterFunc(followsPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			f.timer = nil
			if !m.entryVisible(e) {
				return
			}
			m.loadFollows(e, false)
			m.scheduleFollows(e)
		})
	})
}

func (m *Model) loadChanges(e *docEntry, version DocVersion, from *int) {
	cs := e.history.changes[version.ID]
	if cs == nil {
		cs = &changeState{}
		e.history.changes[version.ID] = cs
	}
	if cs.loading {
		return
	}
	cs.seen = true
	cs.loading = true
	cs.failed = false
	e.bump()
	go func() {
		data, err := fetchChanges(m.app, e.taskID, e.name, from, version.ID)
		m.app.Post(func() {
			cs.loading = false
			if err != nil {
				cs.failed = true
				cs.err = docErrorText(err)
				e.bump()
				return
			}
			cs.data = &data
			e.bump()
		})
	}()
}
