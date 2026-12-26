package spaces

import (
	"encoding/json"
	"fmt"

	s "github.com/egoist/mygo/style"
)

type dataSaid struct {
	Space   string            `json:"space"`
	Rev     int               `json:"rev"`
	Changes []json.RawMessage `json:"changes"`
}

type changeHead struct {
	Key     string `json:"key"`
	Rev     int    `json:"rev"`
	Removed bool   `json:"removed"`
}

func headOf(raw json.RawMessage) changeHead {
	var h changeHead
	_ = json.Unmarshal(raw, &h)
	return h
}

type sessionHead struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

var ownerMe = json.RawMessage(`{"id":"","name":"","role":"owner"}`)

// liveSpace is one space's data as the daemon has it, shared by every page
// that holds it. UI thread only.
type liveSpace struct {
	m     *Model
	space string
	users int

	rows     map[string]json.RawMessage
	rev      int
	hasRev   bool
	me       json.RawMessage
	sessions []json.RawMessage
	runs     []json.RawMessage
	jobs     []json.RawMessage
	pages    map[*attached]bool
	early    []dataSaid
	opening  bool
	again    bool
	stopped  bool
	failed   string
	watchers map[*func()]bool
	written  chan struct{}
	theme    string
}

func (m *Model) hold(space string) *liveSpace {
	l := m.live[space]
	if l == nil {
		l = &liveSpace{
			m: m, space: space, rows: map[string]json.RawMessage{}, me: ownerMe,
			sessions: []json.RawMessage{}, runs: []json.RawMessage{}, jobs: []json.RawMessage{},
			pages: map[*attached]bool{}, watchers: map[*func()]bool{},
		}
		m.live[space] = l
		l.open()
	}
	l.users++
	return l
}

func (m *Model) release(l *liveSpace) {
	if l.users--; l.users > 0 {
		return
	}
	delete(m.live, l.space)
	l.stopped = true
	app, space := m.app, l.space
	go func() { _ = callSpace(app, "space.close", map[string]any{"space": space}, nil) }()
}

func (l *liveSpace) watch(fn func()) (stop func()) {
	l.watchers[&fn] = true
	return func() { delete(l.watchers, &fn) }
}

func (l *liveSpace) changed() {
	for fn := range l.watchers {
		(*fn)()
	}
}

func (l *liveSpace) open() {
	if l.stopped {
		return
	}
	if l.opening {
		l.again = true
		return
	}
	l.opening = true
	args := map[string]any{"space": l.space}
	if l.hasRev {
		args["since"] = l.rev
	}
	go func() {
		var reply opened
		err := callSpace(l.m.app, "space.open", args, &reply)
		l.m.app.Post(func() {
			if err == nil {
				l.take(reply)
				l.failed = ""
			} else if errCode(err) != "NOT_CONNECTED" {
				l.failed = errText(err)
			}
			l.opening = false
			early := l.early
			l.early = nil
			for _, said := range early {
				l.hear(said)
			}
			l.changed()
			if l.again {
				l.again = false
				l.open()
			}
		})
	}()
}

type opened struct {
	Me   json.RawMessage `json:"me"`
	Data struct {
		Rev      int               `json:"rev"`
		Changes  []json.RawMessage `json:"changes"`
		Snapshot *struct {
			Rows []json.RawMessage `json:"rows"`
		} `json:"snapshot"`
	} `json:"data"`
	Sessions []json.RawMessage `json:"sessions"`
	Runs     []json.RawMessage `json:"runs"`
	Jobs     []json.RawMessage `json:"jobs"`
}

func list(in []json.RawMessage) []json.RawMessage {
	if in == nil {
		return []json.RawMessage{}
	}
	return in
}

func (l *liveSpace) take(o opened) {
	l.me = ownerMe
	if len(o.Me) > 0 && string(o.Me) != "null" {
		l.me = o.Me
	}
	l.sessions, l.runs, l.jobs = list(o.Sessions), list(o.Runs), list(o.Jobs)
	if snap := o.Data.Snapshot; snap != nil {
		l.rows = map[string]json.RawMessage{}
		for _, row := range snap.Rows {
			l.rows[headOf(row).Key] = row
		}
		l.tell(map[string]any{"type": "rows", "rev": o.Data.Rev, "rows": list(snap.Rows)})
	} else {
		l.apply(o.Data.Rev, o.Data.Changes)
	}
	l.rev, l.hasRev = o.Data.Rev, true
	l.tell(map[string]any{"type": "sessions", "sessions": l.sessions})
	for _, run := range l.runs {
		l.tell(map[string]any{"type": "run", "run": run})
	}
	for p := range l.pages {
		l.start(p)
	}
}

func (l *liveSpace) hear(said dataSaid) {
	if l.opening || !l.hasRev {
		l.early = append(l.early, said)
		return
	}
	var fresh []json.RawMessage
	first := 0
	for _, change := range said.Changes {
		if rev := headOf(change).Rev; rev > l.rev {
			if len(fresh) == 0 {
				first = rev
			}
			fresh = append(fresh, change)
		}
	}
	if len(fresh) == 0 {
		return
	}
	if first != l.rev+1 {
		l.open()
		return
	}
	l.apply(said.Rev, fresh)
	l.rev = said.Rev
}

func (l *liveSpace) apply(rev int, changes []json.RawMessage) {
	if len(changes) == 0 {
		return
	}
	for _, change := range changes {
		if h := headOf(change); h.Removed {
			delete(l.rows, h.Key)
		} else {
			l.rows[h.Key] = change
		}
	}
	l.tell(map[string]any{"type": "changes", "rev": rev, "changes": changes})
}

func (l *liveSpace) setSessions(sessions []json.RawMessage) {
	l.sessions = list(sessions)
	l.tell(map[string]any{"type": "sessions", "sessions": l.sessions})
	l.changed()
}

func (l *liveSpace) addRun(run json.RawMessage) {
	id := func(raw json.RawMessage) string { return headID(raw).ID }
	next := []json.RawMessage{}
	for _, one := range l.runs {
		if id(one) != id(run) {
			next = append(next, one)
		}
	}
	l.runs = append(next, run)
	l.tell(map[string]any{"type": "run", "run": run})
}

func headID(raw json.RawMessage) sessionHead {
	var h sessionHead
	_ = json.Unmarshal(raw, &h)
	return h
}

func (l *liveSpace) sessionTitle(id string) (string, bool) {
	for _, one := range l.sessions {
		if h := headID(one); h.ID == id {
			return h.Title, true
		}
	}
	return "", false
}

func (l *liveSpace) tell(event any) {
	for p := range l.pages {
		if p.started {
			p.frame.post(event)
		}
	}
}

func (l *liveSpace) start(p *attached) {
	if p.started || !l.hasRev {
		return
	}
	p.started = true
	rows := make([]json.RawMessage, 0, len(l.rows))
	for _, row := range l.rows {
		rows = append(rows, row)
	}
	p.frame.post(map[string]any{
		"type": "start", "me": l.me, "rev": l.rev, "rows": rows,
		"sessions": l.sessions, "runs": l.runs, "jobs": l.jobs, "theme": l.m.themeNow(),
	})
	if p.loaded {
		p.frame.settle()
	}
}

func (m *Model) themeNow() map[string]any {
	p := m.app.Palette.Peek()
	mode := "light"
	if p.Dark {
		mode = "dark"
	}
	return map[string]any{
		"mode": mode,
		"colors": map[string]string{
			"paper": cssColor(p.Paper), "inset": cssColor(p.Inset), "line": cssColor(p.Line),
			"ink": cssColor(p.Ink), "subtle": cssColor(p.Subtle), "accent": cssColor(p.Accent),
		},
	}
}

func cssColor(c s.Color) string {
	if c.A < 255 {
		return fmt.Sprintf("#%02x%02x%02x%02x", c.R, c.G, c.B, c.A)
	}
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}

func (m *Model) retheme() {
	now := m.themeNow()
	raw, _ := json.Marshal(now)
	for _, l := range m.live {
		if l.theme != string(raw) {
			l.theme = string(raw)
			l.tell(map[string]any{"type": "theme", "theme": now})
		}
	}
}
