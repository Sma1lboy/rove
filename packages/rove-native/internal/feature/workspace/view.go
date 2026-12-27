package workspace

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func TabStripVisible(app *state.App, r *feature.Registry) bool {
	id := app.Selected.Get()
	if id == "" {
		return false
	}
	m := managerFor(app, r)
	ts := m.taskState(id)
	return state.TabStripVisible(app.Prefs.Get().TabStrip, len(ts.Tabs.Get()))
}

// LiveUnderHead is whether the selected session's pane may run up under the header's buttons.
func LiveUnderHead(app *state.App) bool {
	id := app.Selected.Get()
	if id == "" || !app.SidebarOpen.Get() {
		return false
	}
	row, ok := app.Row(id)
	return ok && !restingRow(row) && len(attemptsOf(app.Payload.Get().Tasks, id)) == 0
}

func TerminalUnderHead(app *state.App, r *feature.Registry) bool {
	id := app.Selected.Get()
	if id == "" || !app.SidebarOpen.Get() {
		return false
	}
	if row, ok := app.Row(id); !ok || restingRow(row) {
		return false
	}
	m := managerFor(app, r)
	ts := m.taskState(id)
	t, ok := m.selectedLive(ts)
	return ok && !m.effectiveChat(ts, t) && len(attemptsOf(app.Payload.Get().Tasks, id)) == 0
}

func ChatToggle(app *state.App) (shown, on func() bool, toggle func()) {
	current := func() (*Model, *taskState, Tab, bool) {
		m, id := managerIf(app), app.Selected.Get()
		if m == nil || id == "" || m.tasks[id] == nil {
			return nil, nil, Tab{}, false
		}
		ts := m.tasks[id]
		t, ok := m.selectedLive(ts)
		return m, ts, t, ok
	}
	shown = func() bool {
		m, ts, t, ok := current()
		return ok && m.canChat(ts.taskID, t)
	}
	on = func() bool {
		m, ts, t, ok := current()
		return ok && m.chatLit(ts, t)
	}
	toggle = func() {
		if m, _, _, ok := current(); ok {
			m.toggleChatActive()
		}
	}
	return shown, on, toggle
}

func CurrentTab(app *state.App, taskID string) string {
	m := managerIf(app)
	if m == nil || taskID == "" {
		return ""
	}
	ts := m.tasks[taskID]
	if ts == nil {
		return ""
	}
	return ts.SelTab.Peek()
}

// EngineTab is a tracked read of the tab a per-conversation view follows: the
// selected one if it runs an engine, else the first that does. known is false
// until the task's tabs have been listed.
func EngineTab(app *state.App, r *feature.Registry, taskID string) (tabID string, known bool) {
	ts := managerFor(app, r).taskState(taskID)
	tabs := ts.Tabs.Get()
	selected := ts.SelTab.Get()
	known = len(tabs) > 0 || ts.Rev.Get() > 0 || ts.Err.Get() != ""
	for _, t := range tabs {
		if t.Kind != "engine" {
			continue
		}
		if t.ID == selected {
			return t.ID, known
		}
		if tabID == "" {
			tabID = t.ID
		}
	}
	return tabID, known
}

func SelectTab(app *state.App, r *feature.Registry, taskID, tabID string) bool {
	if taskID == "" || tabID == "" {
		return false
	}
	m := managerFor(app, r)
	ts := m.taskState(taskID)
	if _, ok := m.findTab(ts, tabID); ok {
		m.selectTab(ts, tabID)
		return true
	}
	ts.pendingSelect = tabID
	m.refreshTask(ts, true)
	return false
}

func View(app *state.App, r *feature.Registry) {
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	m := managerFor(app, r)
	keys.SetFocusTarget(app, keys.SurfaceWorkspace, func() {
		ts := m.currentTask()
		if ts == nil {
			return
		}
		tab, ok := m.selected(ts)
		if !ok {
			return
		}
		if m.effectiveChatPeek(ts, tab) {
			if m.hooks.ChatFocus != nil {
				m.hooks.ChatFocus(app, ts.taskID, tab.ID)
			}
			return
		}
		m.focusTerminal(ts, tab)
	})
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		selectedLive := func() string {
			id := app.Selected.Get()
			if id == "" {
				return ""
			}
			if !app.Loaded.Get() {
				return id
			}
			if row, ok := app.Row(id); ok && !row.Deleting {
				return id
			}
			return ""
		}
		ui.Show(func() bool { return selectedLive() == "" }, func() {
			selectEmpty(app, r)
		}, func() {})
		ui.DynamicOn(selectedLive, func(taskID string) {
			if taskID == "" {
				return
			}
			workspacePane(app, r, m, taskID)
		})
		m.dialogs(app)
	})
}

func selectEmpty(app *state.App, r *feature.Registry) {
	ui.Show(func() bool { return !app.Loaded.Get() }, func() {
		ui.Box().Style(s.Width(s.Fill), s.Height(s.Fill))
	}, func() {
		ui.Show(func() bool { return len(app.Tasks.Get()) == 0 }, func() {
			if hooks := hooksFor(r); hooks.WelcomeView != nil {
				hooks.WelcomeView(app)
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill))
		}, func() {
			ui.Column().Style(
				s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Gap(6),
			).Children(func() {
				ui.Text(func() string { return i18n.T("workspace.selectOne") }).Style(
					s.FontSize(kit.Type(app).Display), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
				)
				ui.Text(func() string { return i18n.T("workspace.selectHint") }).Style(
					s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
	})
}

func workspacePane(app *state.App, r *feature.Registry, m *Model, taskID string) {
	m.ctx = ui.Current()
	ts := m.taskState(taskID)
	m.enterTask(ts)
	m.notifySelected(ts)
	ui.OnCleanup(func() {
		if m.HoverTab.Peek() != "" {
			m.HoverTab.Set("")
		}
	})
	ui.WatchFunc(func() []Tab { return ts.Tabs.Get() }, func(tabs, _ []Tab) { m.syncTabs(ts, tabs) }, tabdata.Equal)
	resting := func() bool {
		row, ok := app.Row(taskID)
		return ok && restingRow(row)
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.Padding(8, 4, 4, 4), s.Gap(8),
	).Children(func() {
		ui.Show(resting, func() { m.restingPane(app, r, ts) }, func() { m.livePane(app, r, ts) })
	})
}

func (m *Model) livePane(app *state.App, r *feature.Registry, ts *taskState) {
	m.attemptsStrip(app, ts.taskID)
	floats := func() bool {
		return TerminalUnderHead(app, r) && (m.hooks.HasLead == nil || !m.hooks.HasLead(app, ts.taskID))
	}
	ui.Show(func() bool { return TabStripVisible(app, r) && !floats() }, func() {
		m.header(app, r, ts, false)
	}, func() {})
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0), s.Position(s.Relative),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		m.body(app, r, ts)
		m.sessionWave(app, ts.taskID)
		ui.Show(func() bool { return TabStripVisible(app, r) && floats() }, func() {
			m.header(app, r, ts, true)
		}, func() {})
	})
}

func (m *Model) body(app *state.App, r *feature.Registry, ts *taskState) {
	ui.Show(func() bool { return ts.Rev.Get() == 0 && ts.Err.Get() == "" && len(ts.Tabs.Get()) == 0 }, func() {
		ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
			ui.Spinner().Label(func() string { return i18n.T("workspace.loading") })
		})
	}, func() {})
	ui.Show(func() bool { return ts.Err.Get() != "" && len(ts.Tabs.Get()) == 0 }, func() {
		m.tabsError(app, ts)
	}, func() {})
	ui.Show(func() bool { return ts.Rev.Get() > 0 && ts.Err.Get() == "" && len(ts.Tabs.Get()) == 0 }, func() {
		m.noTabs(app, ts)
	}, func() {})
	ui.Show(func() bool { return ts.Err.Get() != "" && len(ts.Tabs.Get()) > 0 }, func() {
		m.tabsErrorBar(app, ts)
	}, func() {})
	ui.Show(func() bool { return len(ts.Tabs.Get()) > 0 }, func() {
		ui.DynamicOn(func() string {
			t, ok := m.selectedLive(ts)
			if !ok {
				return ""
			}
			if m.effectiveChat(ts, t) {
				return "chat:" + t.ID
			}
			return "term"
		}, func(mode string) {
			if tabID, ok := strings.CutPrefix(mode, "chat:"); ok {
				if m.hooks.ChatView != nil {
					m.hooks.ChatView(app, r, ts.taskID, tabID, func() bool {
						if app.Selected.Peek() != ts.taskID {
							return false
						}
						t, ok := m.tabPlain(ts, tabID)
						return ok && m.effectiveChatPeek(ts, t)
					}, func() {
						m.chatEmpty(ts, tabID)
					})
				}
				return
			}
			if mode == "term" {
				m.terminalBody(app, ts)
			}
		})
	}, func() {})
}

func (m *Model) tabsError(app *state.App, ts *taskState) {
	ui.Dynamic(func() {
		kit.Empty(app, kit.EmptyProps{Error: i18n.T("workspace.tabsFailed") + ts.Err.Get(), Key: "workspace-retry", Retry: func() { m.refreshTask(ts, true) }})
	})
}

func (m *Model) tabsErrorBar(app *state.App, ts *taskState) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 10), s.Gap(8), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("workspace.tabsFailed") + ts.Err.Get() }).Style(
			s.FontSize(kit.Type(app).Meta), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		kit.Link(app, "workspace-retry", func() string { return i18n.T("workspace.retry") }, func() { m.refreshTask(ts, true) })
	})
}

func (m *Model) noTabs(app *state.App, ts *taskState) {
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center),
		s.Padding(24), s.Gap(12),
	).Children(func() {
		ui.Text(func() string { return i18n.T("workspace.noTabs") }).Style(
			s.FontSize(kit.Type(app).Meta), s.TextAlign(s.Center), s.MaxWidth(360),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true), s.Justify(s.Center)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "workspace-start-engine", Tone: kit.Primary, Label: func() string {
				if row, ok := m.row(ts.taskID); ok && row.Engine != nil && row.Engine.Name != "" {
					return fmt.Sprintf(i18n.T("workspace.startEngine"), row.Engine.Name)
				}
				return i18n.T("workspace.startSession")
			}, OnClick: func() { m.newTab(ts, "engine") }})
			kit.Button(app, kit.ButtonProps{Key: "workspace-new-session", Tone: kit.Primary, Label: func() string { return i18n.T("workspace.newSession") }, OnClick: func() {
				feature.OpenNewSessionFor(m.app, ts.taskID)
			}})
		})
	})
}
