package files

import (
	"fmt"
	"maps"
	"reflect"
	"rove-native/internal/kit"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

const backgroundTickEvery = time.Second

type backgroundRow struct {
	ID        string `json:"id"`
	Command   string `json:"command"`
	StartedAt int64  `json:"startedAt"`
	Status    string `json:"status"`
	EndedAt   *int64 `json:"endedAt"`
	ExitCode  *int   `json:"exitCode"`
}

func (r backgroundRow) running() bool { return r.Status == "running" }

type backgroundOutput struct {
	Text      string `json:"text"`
	Truncated bool   `json:"truncated"`
}

type backgroundPane struct {
	rows     *ui.Signal[[]backgroundRow]
	listed   *ui.Signal[bool]
	open     *ui.Signal[map[string]bool]
	stopping *ui.Signal[map[string]bool]
	output   *ui.Signal[map[string]backgroundOutput]
	now      *ui.Signal[int64]

	mounted    int
	listBusy   bool
	listAgain  bool
	reading    map[string]bool
	readAgain  map[string]bool
	tickCancel func()
}

func newBackgroundPane() *backgroundPane {
	return &backgroundPane{
		rows:      ui.NewSignalFunc([]backgroundRow(nil), func(a, b []backgroundRow) bool { return reflect.DeepEqual(a, b) }),
		listed:    ui.NewSignal(true),
		open:      ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		stopping:  ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		output:    ui.NewSignalFunc(map[string]backgroundOutput{}, maps.Equal),
		now:       ui.NewSignal(int64(0)),
		reading:   map[string]bool{},
		readAgain: map[string]bool{},
	}
}

func setEntry[V comparable](sig *ui.Signal[map[string]V], key string, v V) {
	next := maps.Clone(sig.Peek())
	next[key] = v
	sig.Set(next)
}

func findBackground(rows []backgroundRow, id string) backgroundRow {
	for _, r := range rows {
		if r.ID == id {
			return r
		}
	}
	return backgroundRow{ID: id}
}

func (m *Model) loadBackground(s *session, again bool) {
	bg := s.background
	if bg.listBusy {
		bg.listAgain = bg.listAgain || again
		return
	}
	bg.listBusy = true
	var reply struct {
		Commands []backgroundRow `json:"commands"`
	}
	m.async(func() error {
		return m.do("background.list", map[string]any{"taskId": s.id}, &reply)
	}, func(err error) {
		bg.listBusy = false
		if err == nil {
			m.setBackgroundRows(s, reply.Commands)
		}
		if bg.listAgain {
			bg.listAgain = false
			m.loadBackground(s, false)
		}
	})
}

func (m *Model) setBackgroundRows(s *session, rows []backgroundRow) {
	bg := s.background
	before := bg.rows.Peek()
	present := map[string]bool{}
	for _, r := range rows {
		present[r.ID] = true
	}
	bg.now.Set(m.checksNow())
	bg.rows.Set(rows)
	for _, r := range before {
		if r.running() && present[r.ID] && bg.open.Peek()[r.ID] && !findBackground(rows, r.ID).running() {
			m.readBackground(s, r.ID, true)
		}
	}
	gone := func(id string) bool { return !present[id] }
	pruneEntries(bg.open, gone)
	pruneEntries(bg.output, gone)
	m.scheduleBackgroundTick(s)
}

func pruneEntries[V comparable](sig *ui.Signal[map[string]V], gone func(string) bool) {
	next := maps.Clone(sig.Peek())
	maps.DeleteFunc(next, func(id string, _ V) bool { return gone(id) })
	sig.Set(next)
}

func (m *Model) readBackground(s *session, id string, again bool) {
	bg := s.background
	if bg.reading[id] {
		if again {
			bg.readAgain[id] = true
		}
		return
	}
	bg.reading[id] = true
	var reply backgroundOutput
	m.async(func() error {
		return m.do("background.output", map[string]any{"taskId": s.id, "id": id}, &reply)
	}, func(err error) {
		delete(bg.reading, id)
		_, had := bg.output.Peek()[id]
		if err == nil {
			setEntry(bg.output, id, reply)
		} else if !had {
			setEntry(bg.output, id, backgroundOutput{Text: fmt.Sprintf(i18n.Peek("files.couldNotRead"), kit.ErrorText(err))})
		}
		if bg.readAgain[id] {
			delete(bg.readAgain, id)
			m.readBackground(s, id, false)
		}
	})
}

func (m *Model) toggleBackground(s *session, id string) {
	bg := s.background
	open := !bg.open.Peek()[id]
	setEntry(bg.open, id, open)
	if open {
		m.readBackground(s, id, true)
	}
}

func (m *Model) toggleBackgroundList(s *session) {
	bg := s.background
	bg.listed.Set(!bg.listed.Peek())
	m.showBackground(s)
}

func (m *Model) showBackground(s *session) {
	bg := s.background
	bg.now.Set(m.checksNow())
	if bg.listed.Peek() {
		for id, open := range bg.open.Peek() {
			if open {
				m.readBackground(s, id, true)
			}
		}
	}
	m.scheduleBackgroundTick(s)
}

func (m *Model) stopBackground(s *session, id string) {
	bg := s.background
	if bg.stopping.Peek()[id] {
		return
	}
	setEntry(bg.stopping, id, true)
	m.async(func() error {
		return m.do("background.stop", map[string]any{"taskId": s.id, "id": id}, nil)
	}, func(err error) {
		pruneEntries(bg.stopping, func(key string) bool { return key == id })
		if err != nil {
			s.fileNotice, s.fileNoticeErr = kit.ErrorText(err), true
			m.bump(s)
		}
		m.loadBackground(s, true)
	})
}

func (m *Model) mountBackground(s *session) {
	s.background.mounted++
	m.loadBackground(s, true)
	// Posted: it writes signals, which a view being built must not.
	m.app.Post(func() { m.showBackground(s) })
}

func (m *Model) unmountBackground(s *session) {
	s.background.mounted--
	m.scheduleBackgroundTick(s)
}

func (m *Model) scheduleBackgroundTick(s *session) {
	bg := s.background
	running := false
	for _, r := range bg.rows.Peek() {
		running = running || r.running()
	}
	if !running || bg.mounted <= 0 || !bg.listed.Peek() || m.ctx == nil || m.ctx.WindowHidden().Peek() {
		if bg.tickCancel != nil {
			bg.tickCancel()
			bg.tickCancel = nil
		}
		return
	}
	if bg.tickCancel == nil {
		bg.tickCancel = m.ctx.After(backgroundTickEvery, func() { m.backgroundTick(s) })
	}
}

func (m *Model) backgroundTick(s *session) {
	bg := s.background
	bg.tickCancel = nil
	bg.now.Set(m.checksNow())
	if m.app.IsOpen() {
		for _, r := range bg.rows.Peek() {
			if r.running() && bg.open.Peek()[r.ID] {
				m.readBackground(s, r.ID, false)
			}
		}
	}
	m.scheduleBackgroundTick(s)
}

func backgroundTiming(r backgroundRow, now int64) string {
	if r.running() {
		return formatDuration(now - r.StartedAt)
	}
	state := ""
	switch {
	case r.Status == "failed" && r.ExitCode != nil:
		state = fmt.Sprintf(i18n.T("files.background.exit"), *r.ExitCode)
	case r.Status == "completed" || r.Status == "stopped":
		state = i18n.T("files.background." + r.Status)
	default:
		state = i18n.T("files.background.ended")
	}
	if r.EndedAt == nil || *r.EndedAt == 0 {
		return state
	}
	return state + " · " + agoText(*r.EndedAt, now)
}
