package terminal

import (
	"time"

	"github.com/egoist/mygo/ui"
)

func (m *manager) eventDocks() []*dock {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.docks) == 0 {
		return nil
	}
	out := make([]*dock, 0, len(m.docks))
	for d := range m.docks {
		out = append(out, d)
	}
	return out
}

func (m *manager) addDock(d *dock) {
	m.mu.Lock()
	m.docks[d] = struct{}{}
	m.mu.Unlock()
}

func (m *manager) removeDock(d *dock) {
	m.mu.Lock()
	delete(m.docks, d)
	m.mu.Unlock()
}

func (m *manager) addPane(p *pane) {
	m.mu.Lock()
	m.panes[p] = struct{}{}
	m.mu.Unlock()
}

func (m *manager) removePane(p *pane) {
	m.mu.Lock()
	delete(m.panes, p)
	m.mu.Unlock()
}

func (m *manager) keyHandler() func(ui.Modifiers, ui.Key) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.keys
}

func (m *manager) hasActivePane(key paneKey, except *pane) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for p := range m.panes {
		if p != except && p.key == key {
			return true
		}
	}
	return false
}

func (m *manager) activePane(taskID, tabID, leafID string) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	m.mu.Lock()
	defer m.mu.Unlock()
	for p := range m.panes {
		if p.key == key {
			return p
		}
	}
	return nil
}

func (m *manager) takeParked(key paneKey) *pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := m.parked[key]
	if p == nil {
		return nil
	}
	delete(m.parked, key)
	p.parked = false
	p.parkedAt = time.Time{}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
		p.parkTimer = nil
	}
	return p
}

func (m *manager) unpark(p *pane) {
	m.mu.Lock()
	if m.parked[p.key] == p {
		delete(m.parked, p.key)
	}
	m.mu.Unlock()
}

func (m *manager) parkPane(p *pane) {
	m.mu.Lock()
	delete(m.panes, p)
	var evict []*pane
	if old := m.parked[p.key]; old != nil && old != p {
		delete(m.parked, p.key)
		evict = append(evict, old)
	}
	m.parked[p.key] = p
	for len(m.parked) > parkedMax {
		var oldest *pane
		for _, q := range m.parked {
			if q == p {
				continue
			}
			if oldest == nil || q.parkedAt.Before(oldest.parkedAt) {
				oldest = q
			}
		}
		if oldest == nil {
			break
		}
		delete(m.parked, oldest.key)
		evict = append(evict, oldest)
	}
	m.mu.Unlock()
	for _, e := range evict {
		e.discardParked()
	}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
	}
	p.parkTimer = time.AfterFunc(parkedIdle, func() {
		m.dispatch(func() { m.disposeParked(p) })
	})
}

func (m *manager) disposeParked(p *pane) {
	m.mu.Lock()
	if p.closed || m.parked[p.key] != p {
		m.mu.Unlock()
		return
	}
	delete(m.parked, p.key)
	m.mu.Unlock()
	p.discardParked()
}

func (p *pane) discardParked() {
	if p.closed {
		return
	}
	p.parked = false
	p.parkedAt = time.Time{}
	if p.parkTimer != nil {
		p.parkTimer.Stop()
		p.parkTimer = nil
	}
	p.closed = true
	p.teardownTerm()
	if p.s != nil {
		p.s.release()
		p.s = nil
	}
}

func (m *manager) paneList() []*pane {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]*pane, 0, len(m.panes))
	for p := range m.panes {
		out = append(out, p)
	}
	return out
}

func (m *manager) pane(taskID, tabID, leafID string) *pane {
	key := paneKey{taskID, tabID, normLeaf(leafID)}
	m.mu.Lock()
	defer m.mu.Unlock()
	if p := m.parked[key]; p != nil && !p.closed {
		return p
	}
	for p := range m.panes {
		if p.key == key {
			return p
		}
	}
	return nil
}
