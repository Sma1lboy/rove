package files

import (
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

func taskStamp(app *state.App) string {
	t, ok := app.SelectedTask()
	if !ok {
		return ""
	}
	act := ""
	if t.Activity != nil {
		act = t.Activity.State
	}
	rs := ""
	if t.RowStatus != nil {
		rs = t.RowStatus.Kind + "/" + t.RowStatus.Reason
	}
	return t.ID + "|" + t.UpdatedAt + "|" + act + "|" + rs
}

func (m *Model) focus(id string, kind panelKind) {
	if m.taskID != id {
		m.lastTouch = time.Time{}
	}
	m.panel = kind
	m.taskID = id
	if id == "" {
		m.stopPoll()
		return
	}
	s := m.session(id)
	switch kind {
	case panelFiles:
		m.ensureTree(s)
		m.ensureDiffFiles(s)
		m.ensureChecks(s)
		if s.opened != "" {
			m.refreshContent(s)
		}
	case panelChanges:
		m.ensureDiffFiles(s)
		m.ensureDoc(s)
		m.ensureNotes(s)
	}
	m.startPoll()
}

func (m *Model) panelClosed(c *ui.Context) {
	if c == nil || m.ctx != c {
		return
	}
	m.stopPoll()
	m.panel = panelNone
	m.taskID = ""
	for _, s := range m.sessions {
		if s.searchCancel != nil {
			s.searchCancel()
			s.searchCancel = nil
		}
	}
	m.ctx = nil
}

func (m *Model) startPoll() {
	if m.polling || m.windowHidden() {
		return
	}
	m.polling = true
	m.schedulePoll()
}

func (m *Model) windowHidden() bool {
	return m.ctx != nil && m.ctx.WindowHidden().Peek()
}

func (m *Model) windowShown(hidden bool) {
	if hidden {
		m.stopPoll()
	} else if !m.polling {
		m.polling = true
		m.pollTick()
	}
	if s := m.sessions[m.taskID]; s != nil {
		m.scheduleBackgroundTick(s)
	}
}

func (m *Model) schedulePoll() {
	if m.ctx == nil || !m.polling {
		m.polling = false
		return
	}
	if m.pollCancel != nil {
		m.pollCancel()
	}
	m.pollCancel = m.ctx.After(pollEvery, m.pollTick)
}

func (m *Model) stopPoll() {
	m.polling = false
	if m.pollCancel != nil {
		m.pollCancel()
		m.pollCancel = nil
	}
}

func (m *Model) pollTick() {
	m.pollCancel = nil
	if m.ctx == nil || m.panel == panelNone || m.taskID == "" {
		m.polling = false
		return
	}
	if m.app.IsOpen() {
		s := m.session(m.taskID)
		switch m.panel {
		case panelFiles:
			m.loadTree(s, false)
			m.loadDiffFiles(s, false)
			m.refreshContent(s)
			if s.background.mounted > 0 {
				m.loadBackground(s, false)
			}
		case panelChanges:
			m.loadDiffFiles(s, false)
			m.refreshDoc(s)
		}
	}
	m.schedulePoll()
}

func (m *Model) touched() {
	if m.ctx == nil || m.taskID == "" || m.panel == panelNone {
		return
	}
	now := m.ctx.Now()
	if !m.lastTouch.IsZero() && now.Sub(m.lastTouch) < touchThrottle {
		return
	}
	m.lastTouch = now
	s := m.session(m.taskID)
	switch m.panel {
	case panelFiles:
		m.loadTree(s, false)
		m.loadDiffFiles(s, true)
		m.loadChecks(s, true)
		m.refreshContent(s)
	case panelChanges:
		m.loadDiffFiles(s, true)
		m.requestDoc(s, true)
		m.loadNotes(s)
	}
}

func (m *Model) reconnected() {
	if m.ctx == nil || m.taskID == "" || m.panel == panelNone {
		return
	}
	s := m.session(m.taskID)
	switch m.panel {
	case panelFiles:
		m.loadTree(s, s.filesState != loadReady)
		m.loadDiffFiles(s, false)
		m.refreshContent(s)
		if s.background.mounted > 0 {
			m.loadBackground(s, true)
		}
	case panelChanges:
		m.loadDiffFiles(s, false)
		m.requestDoc(s, s.doc.kind != "")
	}
}
