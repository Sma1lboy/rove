package update

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	idleAfterHello = 2 * time.Second
	checkEvery     = time.Hour
	askGap         = 5 * time.Hour
)

type store struct {
	path    string
	Skipped string `json:"skipped,omitempty"`
	AskedAt int64  `json:"askedAt,omitempty"`
	Seen    string `json:"seen,omitempty"`
}

func loadStore(dir string) store {
	var st store
	if dir == "" {
		return st
	}
	st.path = filepath.Join(dir, "update.json")
	if data, err := os.ReadFile(st.path); err == nil {
		_ = json.Unmarshal(data, &st)
	}
	return st
}

func (st *store) save() {
	if st.path == "" {
		return
	}
	data, err := json.Marshal(st)
	if err != nil || os.MkdirAll(filepath.Dir(st.path), 0o755) != nil {
		return
	}
	tmp := st.path + ".tmp"
	if os.WriteFile(tmp, data, 0o600) == nil {
		_ = os.Rename(tmp, st.path)
	}
}

// Dialogs mounts the update dialogs and, on first call, starts the check
// schedule. The window frame calls it once.
func Dialogs(app *state.App) {
	m := modelFor(app)
	hidden := ui.Current().WindowHidden()
	ui.Effect(func() { m.setHidden(hidden.Get()) })
	if !m.started {
		m.started = true
		app.Client.OnOpen(func() { m.post(m.connected) })
		app.Client.On("prefs", func(json.RawMessage) { m.spawn(func() { m.prefs() }) })
	}
	promptDialog(app, m)
	newsDialog(app, m)
}

func (m *Model) setHidden(hidden bool) {
	m.hidden = hidden
	if !hidden && m.due {
		m.due = false
		m.backgroundCheck()
	}
}

// connected runs after every bridge hello.
func (m *Model) connected() {
	m.cycle++
	cycle := m.cycle
	// The web client reloads once a restarted Rove is back; drop what that would.
	if m.Restarting.Peek() {
		m.Restarting.Set(false)
		m.Run.Set(nil)
		m.Notice.Set("")
		m.Reply.Set(checkReply{})
		if m.app.Page.Peek() == pageID {
			m.Begin(i18n.LocalePeek())
		}
	}
	m.spawn(func() { m.prefs() })
	m.schedule(idleAfterHello, func() {
		m.post(func() {
			if m.cycle != cycle {
				return
			}
			if hello := m.app.Conn.Peek().Hello; hello != nil {
				m.whatsNew(hello.RoveVersion)
			}
			m.tick(cycle)
		})
	})
}

func (m *Model) tick(cycle int) {
	if m.cycle != cycle {
		return
	}
	if m.hidden {
		m.due = true
	} else {
		m.backgroundCheck()
	}
	m.schedule(checkEvery, func() { m.post(func() { m.tick(cycle) }) })
}

func (m *Model) backgroundCheck() {
	locale := i18n.LocalePeek()
	m.spawn(func() {
		reply, err := m.fetch(locale)
		m.post(func() {
			if err == nil {
				m.Reply.Set(reply)
			}
			m.maybeAsk(time.Now())
		})
	})
}

func versionToAsk(latest string, notify bool, st store, now time.Time) bool {
	if latest == "" || !notify || latest == st.Skipped {
		return false
	}
	return st.AskedAt == 0 || now.Sub(time.UnixMilli(st.AskedAt)) >= askGap
}

func (m *Model) maybeAsk(now time.Time) {
	r := m.Reply.Peek()
	if r.Info == nil || !r.Info.HasUpdate || !versionToAsk(r.Info.Latest, m.Notify.Peek(), m.store, now) {
		return
	}
	if m.Ask.Peek() != nil || m.News.Peek() != nil || m.app.Prompt.Peek() != nil ||
		m.app.PaletteOpen.Peek() || m.app.HelpOpen.Peek() {
		return
	}
	m.store.AskedAt = now.UnixMilli()
	m.store.save()
	m.Ask.Set(&ask{current: r.Current, latest: r.Info.Latest, notes: r.Notes})
}

func (m *Model) accept() {
	m.Ask.Set(nil)
	m.auto = true
	if m.app.Page.Peek() != pageID {
		m.app.Page.Set(pageID)
	} else if m.Checked.Peek() {
		m.runAuto()
	}
}

func (m *Model) skip(version string) {
	m.store.Skipped = version
	m.store.save()
	m.Ask.Set(nil)
}

func semver(v string) (out [3]int) {
	parts := strings.FieldsFunc(v, func(r rune) bool { return r == '.' || r == '-' })
	for i := 0; i < 3 && i < len(parts); i++ {
		out[i], _ = strconv.Atoi(parts[i])
	}
	return out
}

func newer(a, b string) bool {
	x, y := semver(a), semver(b)
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

// notesVersion drops a prerelease suffix other than -next.N.
func notesVersion(v string) string {
	for i := range len(v) {
		if v[i] != '-' {
			continue
		}
		if n, ok := strings.CutPrefix(v[i:], "-next."); ok {
			if _, err := strconv.Atoi(n); err == nil {
				continue
			}
		}
		return v[:i]
	}
	return v
}

func (m *Model) whatsNew(version string) {
	seen := m.store.Seen
	m.store.Seen = version
	m.store.save()
	if seen == "" || !newer(version, seen) {
		return
	}
	locale := i18n.LocalePeek()
	m.spawn(func() {
		ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
		defer cancel()
		var reply struct {
			Notes *note `json:"notes"`
		}
		err := m.request(ctx, "release.notes", map[string]any{"version": notesVersion(version), "locale": locale}, &reply)
		if err != nil {
			reply.Notes = nil
		}
		m.post(func() {
			m.Ask.Set(nil)
			m.News.Set(&news{from: seen, to: version, note: reply.Notes})
		})
	})
}
