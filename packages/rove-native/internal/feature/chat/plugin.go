package chat

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

func Embedded(app *state.App, r *feature.Registry, taskID string, tabID string, focused func() bool, onEmpty func()) {
	c := ui.Current()
	if c == nil {
		return
	}
	m := modelFor(app, r)
	m.ctx = c
	app.Attach(c)
	alive := true
	app.Post(func() {
		if !alive {
			return
		}
		m.SelectTab(taskID, tabID)
		if sess := m.sessionFor(taskID, tabID); sess != nil && sess.status == StatusEmpty && len(sess.pending) == 0 {
			m.Retry()
		}
		if focused != nil && focused() {
			m.focusInput()
		}
	})
	ui.OnCleanup(func() {
		alive = false
		m.ReleaseTab(taskID, tabID)
	})
	if onEmpty != nil {
		ui.Watch(m.Status.Get, func(st, _ Status) {
			if st == StatusEmpty && m.taskID == taskID && m.tabID == tabID {
				app.Post(onEmpty)
			}
		})
	}
	registerSearchShortcuts(app, m)
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(s.Palette.Background),
	).Children(func() {
		chatSearchBar(app, m)
		ui.Show(func() bool { return searchActive(m) }, func() {
			chatSearchResults(app, m)
		}, func() {
			thread(app, m)
		})
		composer(app, m)
		chatDialogs(app, m)
	})
}

func Composer(app *state.App, r *feature.Registry, taskID string, tabID string, focused func() bool) {
	c := ui.Current()
	if c == nil {
		return
	}
	m := modelFor(app, r)
	m.ctx = c
	app.Attach(c)
	alive := true
	app.Post(func() {
		if !alive {
			return
		}
		m.SelectTab(taskID, tabID)
		if focused != nil && focused() {
			m.focusInput()
		}
	})
	ui.OnCleanup(func() {
		alive = false
		m.ReleaseTab(taskID, tabID)
	})
	ui.Column().Style(
		s.Width(s.Fill), s.NoShrink(true),
		s.Background(s.Palette.Background),
	).Children(func() {
		composer(app, m)
		chatDialogs(app, m)
	})
}

func AppendTerminalQuote(app *state.App, taskID, tabID, quote string) {
	modelsMu.Lock()
	m := models[app]
	modelsMu.Unlock()
	if m == nil || taskID == "" || quote == "" {
		return
	}
	if m.taskID != taskID || m.tabID != tabID {
		return
	}
	live := m.Draft.Peek()
	typed := strings.TrimRight(live, "\n ")
	if typed == "" {
		m.SetDraft(quote)
	} else {
		m.SetDraft(typed + "\n\n" + quote)
	}
	m.focusInput()
}

func Focus(app *state.App, r *feature.Registry, taskID, tabID string) bool {
	m := modelFor(app, r)
	m.SelectTab(taskID, tabID)
	if m.input.Valid() {
		m.input.Focus()
		return true
	}
	return false
}
