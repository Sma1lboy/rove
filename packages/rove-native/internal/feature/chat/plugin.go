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
	stopScreen := func() {}
	app.Post(func() {
		if !alive {
			return
		}
		m.SelectTab(taskID, tabID)
		stopScreen = m.screenWatch(taskID, tabID)
		if sess := m.sessionFor(taskID, tabID); sess != nil && sess.status == StatusEmpty && len(sess.pending) == 0 {
			m.Retry()
		}
		if focused != nil && focused() {
			m.focusInput()
		}
	})
	ui.OnCleanup(func() {
		alive = false
		app.Post(func() { stopScreen() })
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
	})
	ui.OnCleanup(func() {
		alive = false
		m.docked = false
		m.ReleaseTab(taskID, tabID)
	})
	rescued := ui.NewSignal(false)
	type dock struct {
		empty, typed, gone bool
	}
	ui.Watch(func() dock {
		text := m.Draft.Get()
		return dock{text == "", strings.TrimSpace(text) != "", engineGone(app, taskID, tabID)}
	}, func(d, _ dock) {
		switch {
		case !rescued.Peek() && d.gone && d.typed && m.taskID == taskID && m.tabID == tabID:
			rescued.Set(true)
		case rescued.Peek() && d.empty && !(m.editor != nil && m.editor.Valid() && m.editor.Focused()):
			rescued.Set(false)
		}
	})
	ui.Column().Style(
		s.Width(s.Fill), s.NoShrink(true),
		s.Background(s.Palette.Background),
	).Children(func() {
		ui.DynamicOn(func() string { return failedKeys(m.Entries.Get()) }, func(string) {
			for _, e := range m.Entries.Peek() {
				if !e.Failed {
					continue
				}
				ui.Column().Style(s.Width(s.Fill), s.Padding(0, 12)).Children(func() {
					ui.Text(e.Text).Style(s.FontSize(metaSize(app)), s.SingleLine(true), s.TextAlign(s.End))
					unsentActions(app, m, e)
				})
			}
		})
		ui.DynamicOn(rescued.Get, func(full bool) {
			m.docked = !full
			if full {
				composer(app, m)
				return
			}
			composerDock(app, m)
		})
		chatDialogs(app, m)
	})
}

func engineGone(app *state.App, taskID, tabID string) bool {
	for _, t := range app.Tabs.Get()[taskID] {
		if t.ID != tabID {
			continue
		}
		if t.Alive != nil && !*t.Alive {
			return false
		}
		if t.EngineAlive != nil && !*t.EngineAlive {
			return true
		}
	}
	for _, task := range app.Payload.Get().Tasks {
		if task.ID == taskID {
			return task.TabStatus[tabID].Reason == "dead"
		}
	}
	return false
}

func failedKeys(entries []*Entry) string {
	var b strings.Builder
	for _, e := range entries {
		if e.Unsent.Get().Failed {
			b.WriteString(e.Key + " ")
		}
	}
	return b.String()
}

func AppendTerminalQuote(app *state.App, taskID, tabID, quote string) bool {
	modelsMu.Lock()
	m := models[app]
	modelsMu.Unlock()
	if m == nil || taskID == "" || quote == "" {
		return false
	}
	if m.docked || m.taskID != taskID || m.tabID != tabID {
		return false
	}
	live := m.Draft.Peek()
	typed := strings.TrimRight(live, "\n ")
	if typed == "" {
		m.SetDraft(quote)
	} else {
		m.SetDraft(typed + "\n\n" + quote)
	}
	m.focusInput()
	return true
}

// ComposerFocused reports whether the chat input holds the focus. rove-web's
// palette then lists only the global commands.
func ComposerFocused(app *state.App, r *feature.Registry) bool {
	m := modelFor(app, r)
	return m.input.Valid() && m.input.FocusWithin()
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
