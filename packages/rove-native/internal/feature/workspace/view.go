package workspace

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func TabStripVisible(app *state.App, r *feature.Registry) bool {
	id := app.Selected.Get()
	if id == "" {
		return false
	}
	m := managerFor(app, r)
	ts := m.taskState(id)
	return state.TabStripVisible(app.Prefs.Get().TabStrip, len(ts.Tabs.Get()))
}

func HeaderActions(app *state.App, r *feature.Registry) {
	id := app.Selected.Get()
	if id == "" {
		return
	}
	m := managerFor(app, r)
	ts := m.taskState(id)
	m.enterTask(ts)
	ui.Show(func() bool {
		t, ok := m.selectedLive(ts)
		return ok && m.canChat(t)
	}, func() {
		m.chatButton(app, ts)
	}, func() {})
	m.addButton(app, ts)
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
	m.refreshTask(ts, false)
	return false
}

type SidebarTab struct {
	ID     string
	Label  string
	Active bool
}

func SidebarTabs(app *state.App, r *feature.Registry, taskID string) []SidebarTab {
	if taskID == "" {
		return nil
	}
	m := managerFor(app, r)
	var ts *taskState
	if app.Selected.Get() == taskID {
		ts = m.taskState(taskID)
		m.enterTask(ts)
	} else {
		ts = m.tasks[taskID]
		if ts == nil {
			return nil
		}
	}
	tabs := ts.Tabs.Get()
	if len(tabs) == 0 {
		return nil
	}
	out := make([]SidebarTab, 0, len(tabs))
	sel := ts.SelTab.Get()
	for _, t := range tabs {
		out = append(out, SidebarTab{ID: t.ID, Label: tabLabel(t), Active: app.Selected.Get() == taskID && t.ID == sel})
	}
	return out
}

func SidebarTabSelect(app *state.App, r *feature.Registry, taskID, tabID string) {
	m := managerFor(app, r)
	ts := m.taskState(taskID)
	m.enterTask(ts)
	app.Select(taskID)
	m.selectTab(ts, tabID)
	m.notifySelected(ts)
}

func SidebarTabClose(app *state.App, r *feature.Registry, taskID, tabID string) {
	m := managerFor(app, r)
	ts := m.taskState(taskID)
	if t, ok := m.findTab(ts, tabID); ok {
		m.closeTabRequest(ts, t)
	}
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
			for _, row := range app.Tasks.Get() {
				if row.ID == id && !row.Deleting {
					return id
				}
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
		m.toastOverlay(app)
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
					s.FontSize(typeScale(app).Display), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
				)
				ui.Text(func() string { return i18n.T("workspace.selectHint") }).Style(
					s.FontSize(typeScale(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
	})
}

func workspacePane(app *state.App, r *feature.Registry, m *Model, taskID string) {
	ts := m.taskState(taskID)
	m.enterTask(ts)
	m.notifySelected(ts)
	ui.OnCleanup(func() {
		if m.HoverTab.Peek() != "" {
			m.HoverTab.Set("")
		}
	})
	ui.WatchFunc(func() []Tab { return ts.Tabs.Get() }, func(tabs, _ []Tab) { m.syncTabs(ts, tabs) }, tabsEqual)
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.Padding(8, 4, 4, 4), s.Gap(8),
	).Children(func() {
		ui.Show(func() bool { return TabStripVisible(app, r) }, func() {
			m.header(app, r, ts)
		}, func() {})
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			m.body(app, r, ts)
		})
	})
}

func (m *Model) header(app *state.App, r *feature.Registry, ts *taskState) {
	ui.Row().Style(
		s.Height(32), s.Width(s.Fill), s.NoShrink(true), s.Gap(4), s.Align(s.Center),
	).Children(func() {
		ui.Row().Style(
			s.Grow(1), s.MinWidth(0), s.Height(s.Fill), s.Gap(2), s.Align(s.Center),
			s.Overflow(s.ScrollX),
		).ScrollbarStyle(ui.ScrollbarStyle{TrackWidth: 3, ThumbWidth: 3}).Children(func() {
			ui.For(ts.Tabs, func(t Tab) string { return t.ID }, func(t Tab) {
				m.tabItem(app, ts, t.ID)
			})
		})
		ui.Show(func() bool {
			t, ok := m.selectedLive(ts)
			return ok && m.canChat(t)
		}, func() {
			m.chatButton(app, ts)
		}, func() {})
		m.addButton(app, ts)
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
			label := tabLabel(t)
			if st := statusText(t); st != "" {
				return label + " · " + st
			}
			return label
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
		PopoverMenu(func(mu *ui.Menu) {
			mu.Item(i18n.Peek("workspace.renameTab")).OnClick(func() {
				if t, ok := m.tabPlain(ts, id); ok {
					m.openRenameTab(ts, t)
				}
			})
			mu.Item(i18n.Peek("workspace.splitRight")).OnClick(func() {
				if t, ok := m.tabPlain(ts, id); ok {
					m.splitOpen(ts, t, "right")
				}
			})
			mu.Item(i18n.Peek("workspace.splitDown")).OnClick(func() {
				if t, ok := m.tabPlain(ts, id); ok {
					m.splitOpen(ts, t, "down")
				}
			})
			mu.Separator()
			mu.Item(i18n.Peek("workspace.closeTab")).OnClick(func() {
				if t, ok := m.tabPlain(ts, id); ok {
					m.closeTabRequest(ts, t)
				}
			})
		}).
		Style(
			s.Height(26), s.MaxWidth(220), s.Padding(0, 6, 0, 12), s.Radius(8), s.Gap(4),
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
		ui.Show(func() bool {
			t, ok := m.tabNow(ts, id)
			return ok && statusOf(t) != statusNone
		}, func() {
			ui.Box().Style(
				s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
				s.Background(func() s.Color {
					t, ok := m.tabNow(ts, id)
					if !ok {
						return app.Palette.Get().Subtle
					}
					return statusColor(app.Palette.Get(), t)
				}),
			)
		}, func() {})
		ui.Box().Key("workspace-tab-close:"+id).
			Label(func() string {
				t, ok := m.tabNow(ts, id)
				if !ok {
					return i18n.T("workspace.closeTab")
				}
				return fmt.Sprintf(i18n.T("workspace.tabLabelClose"), tabLabel(t))
			}).
			OnClick(func() {
				if t, ok := m.tabPlain(ts, id); ok {
					m.closeTabRequest(ts, t)
				}
			}).
			Style(
				s.Width(16), s.Height(16), s.Radius(4), s.Align(s.Center), s.Justify(s.Center),
				s.NoShrink(true), s.Cursor(s.CursorPointer),
				s.Background(s.Transparent),
				s.Hover(s.Background(s.Palette.SurfaceHover)),
			).Children(func() {
			icons.Icon("close").Style(
				s.Width(10), s.Height(10),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}

func (m *Model) chatButton(app *state.App, ts *taskState) {
	mode := func() bool {
		t, ok := m.selectedLive(ts)
		return ok && m.effectiveChat(ts, t)
	}
	ui.Box().Key("workspace-chat-toggle").
		Label(func() string {
			if mode() {
				return i18n.T("workspace.chatHide")
			}
			return i18n.T("workspace.chatShow")
		}).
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
		icons.Icon("message").Style(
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
	btn.PopoverMenuButton(func(mu *ui.Menu) {
		mu.Item(i18n.Peek("workspace.newEngine")).OnClick(func() { m.newTab(ts, "engine") })
		mu.Item(i18n.Peek("workspace.newShell")).OnClick(func() { m.newTab(ts, "shell") })
	}, ui.PopoverMenuButtonOptions{Placement: ui.Placement{Align: s.End}})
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
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Padding(24), s.Gap(10),
	).Children(func() {
		ui.Text(func() string { return i18n.T("workspace.tabsFailed") + ts.Err.Get() }).Style(
			s.FontSize(typeScale(app).Meta), s.TextAlign(s.Center), s.MaxWidth(420),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		ui.Button(func() string { return i18n.T("workspace.retry") }).Key("workspace-retry").OnClick(func() {
			m.refreshTask(ts, true)
		}).Style(s.FontSize(typeScale(app).Meta), s.Padding(4, 12), s.Radius(999))
	})
}

func (m *Model) tabsErrorBar(app *state.App, ts *taskState) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 10), s.Gap(8), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("workspace.tabsFailed") + ts.Err.Get() }).Style(
			s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		ui.Button(func() string { return i18n.T("workspace.retry") }).Key("workspace-retry").OnClick(func() {
			m.refreshTask(ts, true)
		}).Style(s.FontSize(typeScale(app).Meta), s.Padding(2, 8), s.Radius(999))
	})
}

func (m *Model) noTabs(app *state.App, ts *taskState) {
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Align(s.Center), s.Justify(s.Center),
		s.Padding(24), s.Gap(12),
	).Children(func() {
		ui.Text(func() string { return i18n.T("workspace.noTabs") }).Style(
			s.FontSize(typeScale(app).Meta), s.TextAlign(s.Center), s.MaxWidth(360),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true), s.Justify(s.Center)).Children(func() {
			ui.PrimaryButton(func() string { return i18n.T("workspace.newEngine") }).Key("workspace-start-engine").OnClick(func() {
				m.newTab(ts, "engine")
			}).Style(s.FontSize(typeScale(app).Meta), s.Height(28), s.Radius(999), s.Padding(0, 12))
			ui.Button(func() string { return i18n.T("workspace.newShell") }).Key("workspace-start-shell").OnClick(func() {
				m.newTab(ts, "shell")
			}).Style(s.FontSize(typeScale(app).Meta), s.Height(28), s.Radius(999), s.Padding(0, 12))
		})
	})
}

func (m *Model) dialogs(app *state.App) {
	ui.Dialog(m.RenameOpen, func(panel ui.Element) {
		ui.Text(func() string { return m.RenameTitle.Get() }).Style(
			s.FontSize(typeScale(app).Title), s.FontWeight(s.Medium), s.TextColor(s.Palette.Text),
		)
		inp := ui.TextInput(m.RenameText).
			Placeholder(func() string { return i18n.T("workspace.renamePlaceholder") }).
			OnSubmit(m.submitRename)
		inp.Key("workspace-rename-input").
			Label(func() string { return m.RenameTitle.Get() }).
			Style(
				s.Width(300), s.FontSize(typeScale(app).Body), s.Padding(6, 8), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(s.Palette.Border),
				s.Background(s.Palette.Background), s.TextColor(s.Palette.Text),
			)
		inp.Focus()
		ui.Show(func() bool { return m.RenameErr.Get() != "" }, func() {
			ui.Text(func() string { return m.RenameErr.Get() }).Style(
				s.FontSize(typeScale(app).Meta), s.TextColor(s.Palette.Danger),
			)
		}, func() {})
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			ui.Button(func() string { return i18n.T("workspace.cancel") }).Key("workspace-rename-cancel").OnClick(func() {
				m.RenameOpen.Set(false)
				m.RenameErr.Set("")
			}).Style(s.FontSize(typeScale(app).Meta))
			ui.PrimaryButton(func() string { return i18n.T("workspace.save") }).Key("workspace-rename-save").OnClick(m.submitRename).
				Style(s.FontSize(typeScale(app).Meta))
		})
	})
	ui.Dialog(m.ConfirmOpen, func(panel ui.Element) {
		title := m.ConfirmTitle.Peek()
		panel.Role(ui.RoleAlertDialog).Label(title)
		ui.Text(title).Style(s.FontSize(typeScale(app).Title), s.FontWeight(s.Bold), s.TextColor(s.Palette.Text))
		ui.Text(m.ConfirmBody.Peek()).Style(s.FontSize(typeScale(app).Meta), s.TextColor(s.Palette.TextMuted))
		ui.Row().Style(s.Gap(8), s.Justify(s.End)).Children(func() {
			ui.Button(i18n.Peek("workspace.cancel")).Key("workspace-confirm-cancel").OnClick(func() {
				m.ConfirmOpen.Set(false)
			}).Style(s.FontSize(typeScale(app).Meta))
			ui.PrimaryButton(m.ConfirmLabel.Peek()).Key("workspace-confirm-ok").OnClick(func() {
				m.ConfirmOpen.Set(false)
				m.confirm()
			}).Style(s.FontSize(typeScale(app).Meta)).Focus()
		})
	})
}

func (m *Model) toastOverlay(app *state.App) {
	ui.Show(func() bool { return m.Toast.Get() != "" }, func() {
		ui.Row().Style(
			s.Position(s.Absolute), s.Left(0), s.Right(0), s.Bottom(16),
			s.Justify(s.Center),
		).Children(func() {
			ui.Row().Style(
				s.MaxWidth(560), s.Padding(8, 12), s.Gap(10), s.Align(s.Center), s.Radius(10),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Error }),
				s.Background(func() s.Color { return app.Palette.Get().Menu }),
			).Children(func() {
				ui.Text(func() string { return m.Toast.Get() }).Style(
					s.FontSize(typeScale(app).Meta), s.Grow(1),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Box().Key("workspace-toast-close").
					Label(func() string { return i18n.T("workspace.toastClose") }).
					OnClick(func() { m.Toast.Set("") }).
					Style(
						s.Width(18), s.Height(18), s.Radius(4), s.Align(s.Center), s.Justify(s.Center),
						s.Cursor(s.CursorPointer), s.NoShrink(true),
						s.Background(s.Transparent),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(10), s.Height(10),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		})
	}, func() {})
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

type tabStatusKind int

const (
	statusNone tabStatusKind = iota
	statusRunning
	statusNeeds
	statusAttention
	statusUnseen
	statusExited
)

func statusOf(t Tab) tabStatusKind {
	if t.Status != nil {
		switch t.Status.Kind {
		case "busy", "running":
			return statusRunning
		case "needs-input":
			return statusNeeds
		case "attention":
			return statusAttention
		case "unseen":
			return statusUnseen
		}
		if t.Status.Reason == "dead" {
			return statusExited
		}
	}
	if t.Alive != nil && !*t.Alive {
		return statusExited
	}
	if t.EngineAlive != nil && !*t.EngineAlive {
		return statusExited
	}
	return statusNone
}

func statusColor(p theme.Palette, t Tab) s.Color {
	switch statusOf(t) {
	case statusRunning:
		return p.Accent
	case statusNeeds:
		return p.Warning
	case statusAttention:
		return p.Error
	case statusUnseen:
		return p.Info
	case statusExited:
		return p.Subtle
	}
	return p.Subtle
}

func statusText(t Tab) string {
	switch statusOf(t) {
	case statusRunning:
		return i18n.T("workspace.statusRunning")
	case statusNeeds:
		return i18n.T("workspace.statusNeeds")
	case statusAttention:
		return i18n.T("workspace.statusAttention")
	case statusUnseen:
		return i18n.T("workspace.statusUnseen")
	case statusExited:
		return i18n.T("workspace.statusExited")
	}
	return ""
}
