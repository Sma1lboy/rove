package workspace

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func (m *Model) header(app *state.App, r *feature.Registry, ts *taskState) {
	ui.Row().Style(
		s.Height(32), s.Width(s.Fill), s.NoShrink(true), s.Gap(4), s.Align(s.Center),
	).Children(func() {
		ui.Box().Style(s.Grow(1), s.MinWidth(0))
		ui.Row().Style(
			s.MinWidth(0), s.MaxWidth(s.Percent(65)), s.Shrink(1), s.Height(s.Fill), s.Gap(2), s.Align(s.Center),
			s.Overflow(s.ScrollX),
		).ScrollbarStyle(ui.ScrollbarStyle{TrackWidth: 3, ThumbWidth: 3}).Children(func() {
			ui.For(ts.Tabs, func(t Tab) string { return t.ID }, func(t Tab) {
				m.tabItem(app, ts, t.ID)
			})
		})
		m.addButton(app, ts)
		ui.Show(func() bool {
			t, ok := m.selectedLive(ts)
			return ok && m.canChat(t)
		}, func() {
			m.chatButton(app, ts)
		}, func() {})
		if m.hooks.PanelButtons != nil {
			m.hooks.PanelButtons(app, r, m.isBotTask(ts.taskID))
		}
	})
}

func (m *Model) tabItem(app *state.App, ts *taskState, id string) {
	active := func() bool { return ts.SelTab.Get() == id }
	el := ui.Row().Key("workspace-tab:"+id).
		Label(func() string {
			t, ok := m.tabNow(ts, id)
			if !ok {
				return id
			}
			return tabLabel(t)
		}).
		OnClick(func() { m.selectTab(ts, id) }).
		OnHover(func(in bool) {
			if in {
				m.HoverTab.Set(id)
			} else if m.HoverTab.Peek() == id {
				m.HoverTab.Set("")
			}
		}).
		Drag(id).
		DragStartDistance(6).
		DragLook(s.Opacity(1), s.Background(s.Palette.Surface), s.Radius(8)).
		OnDrop(func(dragged string, _ ui.Point) {
			m.moveTab(ts, dragged, id)
		}).
		PopoverMenu(func(mu *ui.Menu) { m.tabMenu(mu, ts, id) }).
		Style(
			s.Height(26), s.MaxWidth(220), s.Padding(0, 12), s.Radius(8), s.Gap(4),
			s.Direction(s.Horizontal), s.Align(s.Center), s.NoShrink(true),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Inset
				}
				if m.HoverTab.Get() == id {
					return p.Hover
				}
				return s.Transparent
			}),
			s.TextColor(func() s.Color {
				if active() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	el.Children(func() {
		ui.Text(func() string {
			t, ok := m.tabNow(ts, id)
			if !ok {
				return ""
			}
			return strconv.Itoa(t.Index + 1)
		}).Style(
			s.FontSize(typeScale(app).Meta), s.NoShrink(true),
			s.TextColor(func() s.Color {
				if active() {
					return app.Palette.Get().Accent
				}
				return app.Palette.Get().Subtle
			}),
		)
		ui.Text(func() string {
			t, ok := m.tabNow(ts, id)
			if !ok {
				return ""
			}
			return tabLabel(t)
		}).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true))
	})
}

func (m *Model) tabMenu(mu *ui.Menu, ts *taskState, id string) {
	t, ok := m.tabPlain(ts, id)
	if !ok {
		return
	}
	mu.Item(i18n.Peek("workspace.closeTab")).OnClick(func() { m.closeTabRequest(ts, t) })
	mu.Item(i18n.Peek("workspace.splitRight")).OnClick(func() { m.splitOpen(ts, t, "right") })
	mu.Item(i18n.Peek("workspace.splitDown")).OnClick(func() { m.splitOpen(ts, t, "down") })
	mu.Item(i18n.Peek("workspace.renameTab")).OnClick(func() { m.openRenameTab(ts, t) })
	mu.Separator()
	mu.Item(i18n.Peek("workspace.newEngine")).OnClick(func() { m.newTab(ts, "engine") })
	if t.Kind == "engine" && m.hooks.Handoff != nil {
		mu.Item(i18n.Peek("workspace.continueEngine")).OnClick(func() { m.hooks.Handoff(m.app, ts.taskID, t.ID) })
	}
	mu.Item(i18n.Peek("workspace.newShell")).OnClick(func() { m.newTab(ts, "shell") })
}

func (m *Model) chatButton(app *state.App, ts *taskState) {
	mode := func() bool {
		t, ok := m.selectedLive(ts)
		return ok && m.effectiveChat(ts, t)
	}
	ui.Box().Key("workspace-chat-toggle").
		Label(func() string { return i18n.T("workspace.chat") }).
		Tooltip(func() string { return i18n.T("workspace.chat") }).
		OnClick(func() { m.toggleChatActive() }).
		Style(
			s.Width(24), s.Height(24), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
			s.NoShrink(true), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if mode() {
					return p.Inset
				}
				if m.HoverTab.Get() == "chat" {
					return p.Hover
				}
				return s.Transparent
			}),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).
		OnHover(func(in bool) {
			if in {
				m.HoverTab.Set("chat")
			} else if m.HoverTab.Peek() == "chat" {
				m.HoverTab.Set("")
			}
		}).Children(func() {
		icons.Icon("message-circle").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				if mode() {
					return app.Palette.Get().Accent
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func (m *Model) addButton(app *state.App, ts *taskState) {
	btn := ui.Box().Key("workspace-new-tab").
		Label(func() string { return i18n.T("workspace.newTab") }).
		Style(
			s.Width(24), s.Height(24), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
			s.NoShrink(true), s.Cursor(s.CursorPointer),
			s.Background(s.Transparent),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).Children(func() {
		icons.Icon("add").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
	m.ensureModPanes()
	panes := ui.NewSignalFunc([]ModPane(nil), modPanesEqual)
	ui.WatchFunc(m.ModPanes.Get, func(list, _ []ModPane) {
		panes.Set(append([]ModPane(nil), list...))
	}, modPanesEqual)
	btn.PopoverMenuButton(func(mu *ui.Menu) {
		mu.Item(i18n.Peek("workspace.newEngine")).OnClick(func() { m.newTab(ts, "engine") })
		mu.Item(i18n.Peek("workspace.newShell")).OnClick(func() { m.newTab(ts, "shell") })
		for _, pane := range panes.Peek() {
			p := pane
			title := p.Title
			if title == "" {
				title = p.ID
			}
			mu.Item(title).OnClick(func() { m.openModPane(ts, p.ID) })
		}
	}, ui.PopoverMenuButtonOptions{Placement: ui.Placement{Align: s.End}})
}

func (m *Model) tabNow(ts *taskState, id string) (Tab, bool) {
	for _, t := range ts.Tabs.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return Tab{}, false
}

func (m *Model) selectedLive(ts *taskState) (Tab, bool) {
	return m.tabNow(ts, ts.SelTab.Get())
}

func (m *Model) tabPlain(ts *taskState, id string) (Tab, bool) {
	for _, t := range ts.tabs {
		if t.ID == id {
			return t, true
		}
	}
	return Tab{}, false
}
