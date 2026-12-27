package workspace

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (m *Model) terminalBody(app *state.App, ts *taskState) {
	ui.DynamicOn(func() string {
		t, ok := m.selectedLive(ts)
		if !ok {
			return ""
		}
		if !t.IsSplit() {
			return "one:" + t.ID + ":" + m.selectedLeaf(ts, t)
		}
		return "split:" + t.ID + ":" + splitKey(t.Split) + ":" + app.Prefs.Get().SplitStyle
	}, func(key string) {
		if key == "" {
			return
		}
		t, ok := m.selected(ts)
		if !ok {
			return
		}
		if !t.IsSplit() {
			m.mountLeaf(app, ts, t, m.selectedLeaf(ts, t))
			return
		}
		root := m.splitNodeEl(app, ts, t.ID, t.Split.Root, "r", false, false)
		root.Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinWidth(0), s.MinHeight(0))
	})
}

func (m *Model) mountLeaf(app *state.App, ts *taskState, tab Tab, leaf string) {
	if m.hooks.TerminalView == nil {
		ui.Box().Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.Background(s.Palette.Background))
		return
	}
	ui.Column().Style(
		s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinHeight(0),
	).Children(func() {
		m.hooks.TerminalView(app, ts.taskID, tab.ID, leaf, func() bool {
			if app.Selected.Peek() != ts.taskID || ts.SelTab.Peek() != tab.ID {
				return false
			}
			cur, ok := m.tabPlain(ts, tab.ID)
			if !ok || m.effectiveChatPeek(ts, cur) {
				return false
			}
			return m.selectedLeafPeek(ts, cur) == leaf
		})
		m.terminalComposer(app, ts, tab, leaf)
	})
}

func (m *Model) terminalComposer(app *state.App, ts *taskState, tab Tab, leaf string) {
	if m.hooks.ChatComposer == nil || m.reg == nil || tab.Kind != "engine" {
		return
	}
	if leaf != "" && leaf != "leaf-1" {
		return
	}
	taskID, tabID, leafID := ts.taskID, tab.ID, leaf
	// One composer at a time: the chat model and its popovers are shared, so
	// the terminal's steps aside while the side panel shows the chat.
	ui.Show(func() bool { return !(m.chatBeside(taskID) && app.RightPanel.Get() == chatPanelID) }, func() {
		m.chatComposer(app, ts, taskID, tabID, leafID)
	}, func() {})
}

func (m *Model) chatComposer(app *state.App, ts *taskState, taskID, tabID, leafID string) {
	m.hooks.ChatComposer(app, m.reg, taskID, tabID, func() bool {
		if app.Selected.Peek() != taskID || ts.SelTab.Peek() != tabID {
			return false
		}
		cur, ok := m.tabPlain(ts, tabID)
		if !ok || m.effectiveChatPeek(ts, cur) {
			return false
		}
		return m.selectedLeafPeek(ts, cur) == leafID
	})
}

func (m *Model) splitNodeEl(app *state.App, ts *taskState, tabID string, node SplitNode, path string, left, top bool) ui.Element {
	if node.Kind == "leaf" {
		return m.leafEl(app, ts, tabID, node.ID, left, top)
	}
	row := node.Orientation == "row"
	var parent ui.Element
	if row {
		parent = ui.Row()
	} else {
		parent = ui.Column()
	}
	parent.Style(
		s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinWidth(0), s.MinHeight(0),
	)
	parent.Children(func() {
		for i, child := range node.Children {
			sub := child
			wrapper := ui.Column()
			attrs := []s.Attr{s.Grow(1), s.Basis(0), s.MinWidth(0), s.MinHeight(0)}
			if row {
				attrs = append(attrs, s.Height(s.Fill))
			} else {
				attrs = append(attrs, s.Width(s.Fill))
			}
			wrapper.Style(attrs...)
			wrapper.Children(func() {
				childLeft := left
				childTop := top
				if row {
					childLeft = i > 0 || left
				} else {
					childTop = i > 0 || top
				}
				el := m.splitNodeEl(app, ts, tabID, sub, path+"."+strconv.Itoa(i), childLeft, childTop)
				el.Style(s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinWidth(0), s.MinHeight(0))
			})
		}
	})
	return parent
}

func (m *Model) leafEl(app *state.App, ts *taskState, tabID, leaf string, left, top bool) ui.Element {
	active := func() bool { return m.leafActive(ts, tabID, leaf) }
	style := app.Prefs.Peek().SplitStyle
	if style == "" {
		style = "line"
	}
	var bt, br, bb, bl float32
	var padTop, marginTop, marginLeft float32
	padTop = 20
	radius := 0
	switch style {
	case "box":
		bt, br, bb, bl = 1, 1, 1, 1
		radius = 7
	case "rail":
		bl = 1
		if top {
			marginTop = 6
		}
	case "rule":
		bt = 1
		padTop = 0
		if left {
			marginLeft = 8
		}
	default:
		if top {
			bt = 1
		}
		if left {
			bl = 1
		}
	}
	name := func() string {
		if t, ok := m.tabNow(ts, tabID); ok {
			if n := leafNames(t)[leaf]; n != "" {
				return n
			}
		}
		return leaf
	}
	labelTop := float32(2)
	if style == "rule" {
		labelTop = -8
	}
	alert := m.watchAlert(ts, tabID, leaf)
	el := ui.Column().
		Key("workspace-leaf:"+tabID+":"+leaf).
		Label(name).
		OnPointer(func(ev ui.PointerEvent) {
			if ev.Kind == ui.PointerPress && ev.Button == 0 {
				if t, ok := m.tabPlain(ts, tabID); ok {
					m.setLeaf(ts, t, leaf)
				}
			}
		}).
		Style(
			s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinWidth(0), s.MinHeight(0),
			s.PaddingTop(padTop), s.MarginTop(marginTop), s.MarginLeft(marginLeft), s.Radius(radius),
			s.BorderWidth(bt, br, bb, bl),
			s.BorderColor(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Accent
				}
				return p.Line
			}),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		)
	el.Children(func() {
		if m.hooks.TerminalView != nil {
			m.hooks.TerminalView(app, ts.taskID, tabID, leaf, func() bool {
				if app.Selected.Peek() != ts.taskID || ts.SelTab.Peek() != tabID {
					return false
				}
				cur, ok := m.tabPlain(ts, tabID)
				if !ok || m.effectiveChatPeek(ts, cur) {
					return false
				}
				return m.selectedLeafPeek(ts, cur) == leaf
			})
		}
		if t, ok := m.tabPlain(ts, tabID); ok {
			m.terminalComposer(app, ts, t, leaf)
		}
		alertRing(app, alert, max(radius-1, 0))
		ui.Row().
			Key("workspace-pane-menu:"+tabID+":"+leaf).
			Label(name).
			Tooltip(func() string { return alertLabel(alert.Get().alert) }).
			OnClick(func() {
				if t, ok := m.tabPlain(ts, tabID); ok {
					m.setLeaf(ts, t, leaf)
				}
			}).
			PopoverMenu(func(mu *ui.Menu) {
				t, ok := m.tabPlain(ts, tabID)
				if !ok {
					return
				}
				mu.Item(i18n.Peek("workspace.splitRight")).OnClick(func() {
					m.setLeaf(ts, t, leaf)
					m.splitOpen(ts, t, "right")
				})
				mu.Item(i18n.Peek("workspace.splitDown")).OnClick(func() {
					m.setLeaf(ts, t, leaf)
					m.splitOpen(ts, t, "down")
				})
				mu.Separator()
				mu.Item(i18n.Peek("workspace.renamePane")).OnClick(func() { m.openRenameLeaf(ts, t, leaf) })
				mu.Item(i18n.Peek("workspace.closePane")).OnClick(func() { m.closeLeafRequest(ts, t, leaf) })
			}).
			Style(
				s.Position(s.Absolute), s.Right(6), s.Top(labelTop), s.Gap(4), s.Align(s.Center),
				s.Padding(0, 6), s.Radius(999), s.Cursor(s.CursorPointer),
				s.BorderWidth(1), s.BorderColor(func() s.Color {
					if k := alert.Get().alert; k != alertNone {
						return alertTone(app.Palette.Get(), k)
					}
					return s.Transparent
				}),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
			).Children(func() {
			alertMark(app, alert)
			ui.Text(name).Style(
				s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if k := alert.Get().alert; k != alertNone {
						return alertTone(p, k)
					}
					if active() {
						return p.Accent
					}
					return p.Subtle
				}),
			)
		})
	})
	return el
}

func (m *Model) leafActive(ts *taskState, tabID, leaf string) bool {
	if ts.SelTab.Get() != tabID {
		return false
	}
	t, ok := m.tabNow(ts, tabID)
	if !ok {
		return false
	}
	if t.Split == nil {
		return leaf == ""
	}
	cur := ts.SelLeaf.Get()
	if cur == "" || (len(t.Leaves()) > 1 && !t.HasLeaf(cur)) {
		cur = m.activeLeaf(ts, t)
	}
	return cur == leaf
}
