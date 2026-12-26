package terminal

import (
	"context"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/state"
)

func (m *manager) session(taskID string) *tabSession {
	s := m.sessions[taskID]
	if s == nil {
		s = &tabSession{
			app:    m.app,
			m:      m,
			taskID: taskID,
			Tabs:   ui.NewSignalFunc([]Tab(nil), tabdata.Equal),
			Gen:    ui.NewSignal(0),
			Rev:    ui.NewSignal(0),
			Err:    ui.NewSignal(""),
		}
		m.sessions[taskID] = s
	}
	return s
}

type tabSession struct {
	app    *state.App
	m      *manager
	taskID string

	Tabs *ui.Signal[[]Tab]
	Gen  *ui.Signal[int]
	Rev  *ui.Signal[int]
	Err  *ui.Signal[string]

	tabs      []Tab
	refs      int
	fetching  bool
	requested bool
	again     bool
	seq       int
}

func (s *tabSession) retain() {
	s.refs++
}

func (s *tabSession) release() {
	if s.refs > 0 {
		s.refs--
	}
}

func (s *tabSession) refresh(force bool) {
	if !force && s.requested {
		return
	}
	if s.taskID == "" || !s.app.IsOpen() {
		return
	}
	s.requested = true
	if s.fetching {
		if force {
			s.again = true
		}
		return
	}
	s.fetching = true
	s.seq++
	seq := s.seq
	taskID := s.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply tabdata.Reply
		err := s.m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &reply)
		s.m.dispatch(func() { s.finish(seq, reply, err) })
	}()
}

func (s *tabSession) finish(seq int, reply tabdata.Reply, err error) {
	if seq != s.seq {
		return
	}
	s.fetching = false
	if err != nil {
		if tabdata.APICode(err) == "NOT_CONNECTED" {
			if s.again && s.app.IsOpen() {
				s.again = false
				s.refresh(true)
				return
			}
			s.again = false
			return
		}
		s.again = false
		s.Err.Set(tabdata.ErrorText(err))
		s.Gen.Set(s.Gen.Peek() + 1)
		return
	}
	tabs := reply.Indexed()
	s.tabs = tabs
	s.Tabs.Set(tabs)
	s.Err.Set("")
	s.Rev.Set(s.Rev.Peek() + 1)
	s.Gen.Set(s.Gen.Peek() + 1)
	if s.again {
		s.again = false
		s.refresh(true)
	}
}

func (s *tabSession) setAlive(id string, alive bool) {
	if len(s.tabs) == 0 {
		return
	}
	next := make([]Tab, len(s.tabs))
	copy(next, s.tabs)
	changed := false
	for i := range next {
		if next[i].ID != id {
			continue
		}
		if next[i].Alive != nil && *next[i].Alive == alive {
			return
		}
		next[i].Alive = new(alive)
		changed = true
	}
	if !changed {
		return
	}
	s.tabs = next
	s.Tabs.Set(next)
}

func (s *tabSession) find(id string) (Tab, bool) {
	for _, t := range s.tabs {
		if t.ID == id {
			return t, true
		}
	}
	return Tab{}, false
}

func TabCache(app *state.App, taskID string) (tabs []Tab, loaded bool, errMsg string) {
	if taskID == "" {
		return nil, true, ""
	}
	s := managerFor(app).session(taskID)
	s.refresh(false)
	tabs = s.Tabs.Get()
	rev := s.Rev.Get()
	errMsg = s.Err.Get()
	return tabs, rev > 0 || errMsg != "", errMsg
}

func HoldTabs(app *state.App, taskID string) func() {
	if taskID == "" {
		return func() {}
	}
	s := managerFor(app).session(taskID)
	s.retain()
	s.refresh(false)
	return s.release
}
