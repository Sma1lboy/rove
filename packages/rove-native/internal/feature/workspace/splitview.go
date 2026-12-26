package workspace

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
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
	weights := m.groupWeights(ts.taskID, tabID, path, len(node.Children))
	var parent ui.Element
	if row {
		parent = ui.Row()
	} else {
		parent = ui.Column()
	}
	parent.Style(
		s.Grow(1), s.Width(s.Fill), s.Height(s.Fill), s.MinWidth(0), s.MinHeight(0),
		s.Position(s.Relative),
	)
	parent.Children(func() {
		for i, child := range node.Children {
			idx := i
			sub := child
			wrapper := ui.Column()
			attrs := []s.Attr{
				s.Grow(func() float32 {
					vals := weights.Get()
					if idx < len(vals) {
						return vals[idx]
					}
					return 1
				}),
				s.MinWidth(0), s.MinHeight(0),
			}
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
		for i := 1; i < len(node.Children); i++ {
			m.dividerEl(app, ts, tabID, path, row, i, weights, parent)
		}
	})
	return parent
}

func (m *Model) dividerEl(app *state.App, ts *taskState, tabID, path string, row bool, i int, weights *ui.Signal[[]float32], parent ui.Element) ui.Element {
	var (
		dragging     bool
		startX       float32
		startY       float32
		startWeights []float32
	)
	el := ui.Box().
		Key("workspace-split-handle:" + path + ":" + strconv.Itoa(i)).
		Label(func() string { return i18n.T("workspace.splitResize") }).
		OnPointer(func(ev ui.PointerEvent) {
			switch ev.Kind {
			case ui.PointerPress:
				if ev.Button != 0 {
					return
				}
				dragging = true
				startX, startY = ev.Window.X, ev.Window.Y
				startWeights = append([]float32(nil), weights.Peek()...)
			case ui.PointerMove:
				if !dragging || len(startWeights) != len(weights.Peek()) || i >= len(startWeights) || i < 1 {
					return
				}
				b := parent.Bounds()
				var extent, delta float32
				if row {
					extent, delta = b.W, ev.Window.X-startX
				} else {
					extent, delta = b.H, ev.Window.Y-startY
				}
				if extent <= 0 {
					return
				}
				total := float32(0)
				for _, w := range startWeights {
					total += w
				}
				if total <= 0 {
					return
				}
				pair := startWeights[i-1] + startWeights[i]
				change := delta / extent * total
				a := startWeights[i-1] + change
				bw := startWeights[i] - change
				minW := total * 0.08
				if minW*2 > pair {
					minW = pair / 2
				}
				if a < minW {
					a = minW
					bw = pair - minW
				}
				if bw < minW {
					bw = minW
					a = pair - minW
				}
				next := append([]float32(nil), startWeights...)
				next[i-1] = a
				next[i] = bw
				weights.Set(next)
			case ui.PointerRelease, ui.PointerCancel:
				dragging = false
			}
		})
	attrs := []s.Attr{
		s.Position(s.Absolute),
		s.Background(s.Transparent),
		s.Hover(s.Background(s.Palette.BorderStrong)),
	}
	if row {
		attrs = append(attrs,
			s.Left(dividerFraction(weights, i)), s.Top(0), s.Bottom(0),
			s.Width(1), s.HitSlopX(3), s.Cursor(s.CursorResizeColumn),
		)
	} else {
		attrs = append(attrs,
			s.Top(dividerFraction(weights, i)), s.Left(0), s.Right(0),
			s.Height(1), s.HitSlopY(3), s.Cursor(s.CursorResizeRow),
		)
	}
	el.Style(attrs...)
	return el
}

func dividerFraction(weights *ui.Signal[[]float32], i int) func() s.Length {
	return func() s.Length {
		vals := weights.Get()
		if i <= 0 || i >= len(vals) {
			return s.Percent(0)
		}
		total, before := float32(0), float32(0)
		for j, w := range vals {
			total += w
			if j < i {
				before += w
			}
		}
		if total <= 0 {
			return s.Percent(0)
		}
		return s.Percent(before / total * 100)
	}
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
	labelTop := float32(2)
	if style == "rule" {
		labelTop = -8
	}
	el := ui.Column().
		Key("workspace-leaf:"+tabID+":"+leaf).
		Label(func() string {
			t, ok := m.tabNow(ts, tabID)
			if !ok {
				return leaf
			}
			if n := leafNames(t)[leaf]; n != "" {
				return n
			}
			return leaf
		}).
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
		ui.Row().
			Key("workspace-pane-menu:"+tabID+":"+leaf).
			Label(func() string {
				t, ok := m.tabNow(ts, tabID)
				if !ok {
					return leaf
				}
				if n := leafNames(t)[leaf]; n != "" {
					return n
				}
				return leaf
			}).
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
				s.Position(s.Absolute), s.Right(6), s.Top(labelTop),
				s.Padding(0, 4), s.Radius(4), s.Cursor(s.CursorPointer),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
			).Children(func() {
			ui.Text(func() string {
				t, ok := m.tabNow(ts, tabID)
				if !ok {
					return leaf
				}
				if n := leafNames(t)[leaf]; n != "" {
					return n
				}
				return leaf
			}).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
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
