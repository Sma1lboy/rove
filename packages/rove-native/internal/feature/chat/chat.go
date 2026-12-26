package chat

import (
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App, r *feature.Registry) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = New(app)
		models[app] = m
	}
	m.registry = r
	return m
}

func View(app *state.App, r *feature.Registry) {
	view(app, modelFor(app, r), true)
}

func view(app *state.App, m *Model, watchSelection bool) {
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
		active := c.WindowActive()
		ui.Watch(func() bool { return active.Get() }, func(on, prev bool) {
			if on && !prev {
				checkDayClock(app)
			}
		})
	}
	ui.WatchFunc(func() theme.Palettes { return app.Palettes.Get() }, func(pals, _ theme.Palettes) {
		m.applyPalettes(pals)
	}, func(a, b theme.Palettes) bool { return a == b })
	ui.Watch(func() float64 { return app.Prefs.Get().UIFontSize }, func(_, _ float64) {
		m.setMarkdownTheme()
		m.themeGen.Set(m.themeGen.Peek() + 1)
	})
	if watchSelection {
		ui.Watch(app.Selected.Get, func(id, prev string) {
			m.Select(id)
			m.focusInput()
		})
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(s.Palette.Background),
	).Children(func() {
		ui.Show(func() bool { return app.Selected.Get() != "" }, func() {
			panel(app, m)
		}, func() {
			emptyState(app)
		})
		chatDialogs(app, m)
	})
}

func panel(app *state.App, m *Model) {
	m.setMarkdownTheme()
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(s.Palette.Background),
	).Children(func() {
		thread(app, m)
		ui.Show(func() bool { return m.Live.Get().LiveErr != "" }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768)).Children(func() {
					ui.Text(func() string { return i18n.T("chat.liveUnavailable") + m.Live.Get().LiveErr }).Style(
						s.FontSize(metaSize(app)), s.Padding(4, 12),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		}, func() {})
		ui.Show(func() bool { return m.liveStatusVisible() }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Padding(2, 12, 4, 12)).Children(func() {
					liveStatusRow(app, m)
				})
			})
		}, func() {})
		ui.Show(func() bool { return composerVisible(app) }, func() {
			composer(app, m)
		}, func() {})
	})
}

func composerVisible(app *state.App) bool {
	t, ok := selectedTask(app)
	if !ok {
		return true
	}
	if t.Engine == nil {
		return false
	}
	id := strings.TrimSpace(t.Engine.ID)
	if id == "" {
		return false
	}
	if strings.EqualFold(id, "generic") || strings.EqualFold(strings.TrimSpace(t.Engine.Name), "generic") {
		return false
	}
	return true
}

func selectedTask(app *state.App) (bridge.TaskRow, bool) {
	return app.SelectedTask()
}

func selectedChatsAsBot(app *state.App) bool {
	t, ok := selectedTask(app)
	return ok && (t.Connector == "bot" || t.Connector == "bot-chat")
}

func slug(text string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(text) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			dash = false
			continue
		}
		if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	return strings.TrimRight(b.String(), "-")
}

func emptyState(app *state.App) {
	ui.Show(func() bool { return len(app.Tasks.Get()) == 0 }, func() {
		welcomeView(app)
	}, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(6),
		).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.selectOne") }).Style(
				s.FontSize(displaySize(app)), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
			)
			ui.Text(func() string { return i18n.T("sessions.selectHint") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}
