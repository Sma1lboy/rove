package workspace

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

type newTabReply struct {
	TabID  string `json:"tabId"`
	TaskID string `json:"taskId"`
}

type splitReply struct {
	Leaf    string     `json:"leaf"`
	Changed bool       `json:"changed"`
	Split   *SplitView `json:"split"`
}

func reindex(tabs []Tab) {
	for i := range tabs {
		tabs[i].Index = i
	}
}

func (m *Model) newTab(ts *taskState, kind string) {
	taskID := ts.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply newTabReply
		err := m.do(ctx, "tab.new", map[string]any{"taskId": taskID, "kind": kind}, &reply)
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
				return
			}
			cur := m.tasks[taskID]
			if cur == nil {
				return
			}
			if reply.TaskID != "" && reply.TaskID != taskID {
				m.refreshTask(cur, true)
				m.app.Select(reply.TaskID)
				return
			}
			if reply.TabID != "" {
				cur.pendingSelect = reply.TabID
			}
			m.refreshTask(cur, true)
		})
	}()
}

func (m *Model) openRenameTab(ts *taskState, tab Tab) {
	m.rename = renameTarget{kind: "tab", taskID: ts.taskID, tabID: tab.ID}
	m.RenameTitle.Set(i18n.Peek("workspace.renameTab"))
	m.RenameText.Set(tabLabelPeek(tab))
	m.RenameErr.Set("")
	m.RenameOpen.Set(true)
}

func (m *Model) openRenameLeaf(ts *taskState, tab Tab, leaf string) {
	m.rename = renameTarget{kind: "leaf", taskID: ts.taskID, tabID: tab.ID, leafID: leaf}
	m.RenameTitle.Set(i18n.Peek("workspace.renamePane"))
	m.RenameText.Set(leafNames(tab)[leaf])
	m.RenameErr.Set("")
	m.RenameOpen.Set(true)
}

func (m *Model) submitRename() {
	target := m.rename
	text := strings.TrimSpace(m.RenameText.Peek())
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var err error
		switch target.kind {
		case "tab":
			err = m.do(ctx, "tab.rename", map[string]any{
				"taskId": target.taskID,
				"tabId":  target.tabID,
				"title":  text,
			}, nil)
		case "leaf":
			var reply splitReply
			err = m.do(ctx, "tab.split", map[string]any{
				"taskId": target.taskID,
				"tabId":  target.tabID,
				"action": "rename",
				"leafId": target.leafID,
				"title":  text,
			}, &reply)
		}
		m.dispatch(func() {
			if err != nil {
				m.RenameErr.Set(i18n.Peek("workspace.renameFailed") + errorText(err))
				return
			}
			m.RenameOpen.Set(false)
			m.RenameErr.Set("")
			if ts := m.tasks[target.taskID]; ts != nil {
				m.refreshTask(ts, true)
			}
		})
	}()
}

func (m *Model) askConfirm(title, body, label string, fn func()) {
	m.ConfirmTitle.Set(title)
	m.ConfirmBody.Set(body)
	m.ConfirmLabel.Set(label)
	m.confirmFn = fn
	m.ConfirmOpen.Set(true)
}

func (m *Model) confirm() {
	fn := m.confirmFn
	m.confirmFn = nil
	if fn != nil {
		fn()
	}
}

func (m *Model) closeTabRequest(ts *taskState, tab Tab) {
	if tab.HasLivePane() {
		m.askConfirm(
			fmt.Sprintf(i18n.Peek("workspace.closeTabTitle"), tabLabelPeek(tab)),
			i18n.Peek("workspace.closeTabBody"),
			i18n.Peek("workspace.closeTab"),
			func() { m.closeTab(ts, tab.ID) },
		)
		return
	}
	m.closeTab(ts, tab.ID)
}

func (m *Model) closeTab(ts *taskState, tabID string) {
	old := ts.tabs
	next := make([]Tab, 0, len(old))
	for _, t := range old {
		if t.ID != tabID {
			next = append(next, t)
		}
	}
	reindex(next)
	ts.tabs = next
	ts.Tabs.Set(next)
	m.syncTabs(ts, next)
	taskID := ts.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "tab.close", map[string]any{"taskId": taskID, "tabId": tabID}, nil)
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
			}
			if cur := m.tasks[taskID]; cur != nil {
				m.refreshTask(cur, true)
			}
		})
	}()
}

func (m *Model) moveTab(ts *taskState, draggedID, targetID string) {
	if draggedID == targetID || draggedID == "" || targetID == "" {
		return
	}
	old := ts.tabs
	from, to := -1, -1
	for i, t := range old {
		if t.ID == draggedID {
			from = i
		}
		if t.ID == targetID {
			to = i
		}
	}
	if from < 0 || to < 0 || from == to {
		return
	}
	rest := make([]Tab, 0, len(old)-1)
	rest = append(rest, old[:from]...)
	rest = append(rest, old[from+1:]...)
	next := make([]Tab, 0, len(old))
	next = append(next, rest[:to]...)
	next = append(next, old[from])
	next = append(next, rest[to:]...)
	reindex(next)
	ts.tabs = next
	ts.Tabs.Set(next)
	m.syncTabs(ts, next)
	direction := "down"
	steps := to - from
	if steps < 0 {
		direction = "up"
		steps = -steps
	}
	taskID := ts.taskID
	go func() {
		var err error
		for i := 0; i < steps; i++ {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			err = m.do(ctx, "tab.move", map[string]any{
				"taskId":    taskID,
				"tabId":     draggedID,
				"direction": direction,
			}, nil)
			cancel()
			if err != nil {
				break
			}
		}
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
			}
			if cur := m.tasks[taskID]; cur != nil {
				m.refreshTask(cur, true)
			}
		})
	}()
}

func (m *Model) splitOpen(ts *taskState, tab Tab, direction string) {
	leaf := m.selectedLeaf(ts, tab)
	if leaf == "" {
		leaf = "leaf-1"
	}
	args := map[string]any{
		"taskId":    ts.taskID,
		"tabId":     tab.ID,
		"action":    "open",
		"direction": direction,
		"leafId":    leaf,
	}
	if m.hooks.TerminalSize != nil {
		if cols, rows, ok := m.hooks.TerminalSize(m.app, ts.taskID, tab.ID, leaf); ok && cols > 0 && rows > 0 {
			args["cols"] = cols
			args["rows"] = rows
		}
	}
	key := m.chatKey(ts, tab.ID)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply splitReply
		err := m.do(ctx, "tab.split", args, &reply)
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
				return
			}
			if !reply.Changed {
				m.toast(i18n.Peek("workspace.splitTooSmall"))
				return
			}
			if reply.Split != nil && reply.Leaf != "" {
				m.leafMem[key] = leafMem{sig: leafSignature(reply.Split), leaf: reply.Leaf}
				ts.SelLeaf.Set(reply.Leaf)
			}
			cur := m.tasks[ts.taskID]
			if cur == nil {
				return
			}
			m.refreshTask(cur, true)
			if reply.Split != nil && reply.Leaf != "" {
				if t, ok := m.findTab(cur, tab.ID); ok {
					m.app.Post(func() { m.setLeaf(cur, t, reply.Leaf) })
				}
			}
		})
	}()
}

func leafOwn(tab Tab, leaf string) bool {
	for _, l := range tab.Leaves() {
		if l.ID == leaf {
			return l.Own
		}
	}
	return false
}

func (m *Model) closeLeafRequest(ts *taskState, tab Tab, leaf string) {
	if tab.Kind == "engine" && leafOwn(tab, leaf) {
		m.askConfirm(
			fmt.Sprintf(i18n.Peek("workspace.closePaneTitle"), leafNames(tab)[leaf]),
			i18n.Peek("workspace.closePaneBody"),
			i18n.Peek("workspace.closePane"),
			func() { m.closeLeaf(ts, tab, leaf) },
		)
		return
	}
	m.closeLeaf(ts, tab, leaf)
}

func (m *Model) closeLeaf(ts *taskState, tab Tab, leaf string) {
	taskID, tabID := ts.taskID, tab.ID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply splitReply
		err := m.do(ctx, "tab.split", map[string]any{
			"taskId": taskID,
			"tabId":  tabID,
			"action": "close",
			"leafId": leaf,
		}, &reply)
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
			}
			if cur := m.tasks[taskID]; cur != nil {
				if err == nil && reply.Split != nil {
					delete(m.leafMem, taskID+"::"+tabID)
					cur.SelLeaf.Set(reply.Split.ActiveLeafID)
				}
				m.refreshTask(cur, true)
			}
		})
	}()
}

func (m *Model) currentTask() *taskState {
	id := m.app.Selected.Peek()
	if id == "" {
		return nil
	}
	return m.tasks[id]
}

func (m *Model) stepTab(ts *taskState, delta int) {
	tabs := ts.tabs
	if len(tabs) == 0 {
		return
	}
	at := -1
	sel := ts.SelTab.Peek()
	for i, t := range tabs {
		if t.ID == sel {
			at = i
			break
		}
	}
	if at < 0 {
		at = 0
	}
	m.selectTab(ts, tabs[(at+delta+len(tabs))%len(tabs)].ID)
}

func (m *Model) renameActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	tab, ok := m.selected(ts)
	if !ok {
		return
	}
	if tab.IsSplit() {
		m.openRenameLeaf(ts, tab, m.selectedLeaf(ts, tab))
		return
	}
	m.openRenameTab(ts, tab)
}

func (m *Model) closeActiveTab() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.closeTabRequest(ts, tab)
	}
}

func (m *Model) closeActiveLeaf() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok && tab.IsSplit() {
		m.closeLeafRequest(ts, tab, m.selectedLeaf(ts, tab))
	}
}

func (m *Model) splitActive(direction string) {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.splitOpen(ts, tab, direction)
	}
}

func (m *Model) cycleActiveLeaf() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.cycleLeaf(ts, tab, 1)
	}
}

func (m *Model) toggleChatActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.toggleChat(ts, tab)
	}
}

func (m *Model) resetActive() {
	ts := m.currentTask()
	if ts == nil {
		return
	}
	if tab, ok := m.selected(ts); ok {
		m.resetLeafRequest(ts, tab)
	}
}

func (m *Model) resetLeafRequest(ts *taskState, tab Tab) {
	if tab.Kind == "engine" {
		m.toast(i18n.Peek("workspace.resetEngine"))
		return
	}
	m.askConfirm(
		i18n.Peek("workspace.resetTitle"),
		i18n.Peek("workspace.resetBody"),
		i18n.Peek("workspace.reset"),
		func() { m.resetLeaf(ts, tab, m.selectedLeaf(ts, tab)) },
	)
}

func (m *Model) resetLeaf(ts *taskState, tab Tab, leaf string) {
	if leaf == "" {
		leaf = "leaf-1"
	}
	args := map[string]any{
		"taskId": ts.taskID,
		"tabId":  tab.ID,
		"action": "reset",
		"leafId": leaf,
	}
	if m.hooks.TerminalSize != nil {
		if cols, rows, ok := m.hooks.TerminalSize(m.app, ts.taskID, tab.ID, leaf); ok && cols > 0 && rows > 0 {
			args["cols"] = cols
			args["rows"] = rows
		}
	}
	taskID, tabID := ts.taskID, tab.ID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply splitReply
		err := m.do(ctx, "tab.split", args, &reply)
		m.dispatch(func() {
			if err != nil {
				m.fail(err)
				return
			}
			if cur := m.tasks[taskID]; cur != nil {
				m.refreshTask(cur, true)
			}
			if m.hooks.TerminalReattach != nil {
				m.hooks.TerminalReattach(m.app, taskID, tabID, leaf)
			}
		})
	}()
}

func (m *Model) searchActive() {
	ts := m.currentTask()
	if ts == nil || m.hooks.TerminalSearch == nil {
		return
	}
	if tab, ok := m.selected(ts); ok && !m.effectiveChatPeek(ts, tab) {
		m.hooks.TerminalSearch(m.app, ts.taskID, tab.ID, m.selectedLeaf(ts, tab))
	}
}

func (m *Model) handleKey(mods ui.Modifiers, key ui.Key) bool {
	ts := m.currentTask()
	if ts == nil || len(ts.tabs) == 0 {
		return false
	}
	tab, hasTab := m.selected(ts)
	switch {
	case mods == 0 && key == ui.KeyF2:
		if !hasTab {
			return false
		}
		if tab.IsSplit() {
			m.openRenameLeaf(ts, tab, m.selectedLeaf(ts, tab))
		} else {
			m.openRenameTab(ts, tab)
		}
		return true
	case mods == 0 && (key == ui.KeyF3 || key == ui.KeyF4):
		if hasTab && tab.IsSplit() {
			m.cycleLeaf(ts, tab, 1)
			return true
		}
		return false
	case mods == 0 && key == ui.KeyF5:
		if hasTab {
			m.resetLeafRequest(ts, tab)
			return true
		}
		return false
	case mods == ui.Ctrl && key == ui.KeyBracketRight:
		m.stepTab(ts, 1)
		return true
	case mods == ui.Ctrl && key == ui.KeyBracketLeft:
		m.stepTab(ts, -1)
		return true
	case mods == ui.Ctrl && key >= ui.Key1 && key <= ui.Key9:
		i := int(key - ui.Key1)
		if i < len(ts.tabs) {
			m.selectTab(ts, ts.tabs[i].ID)
		}
		return true
	case mods == ui.Ctrl && key == ui.KeyBackslash:
		if hasTab {
			m.splitOpen(ts, tab, "right")
			return true
		}
	case mods == ui.Ctrl && key == ui.KeyEqual:
		if hasTab {
			m.splitOpen(ts, tab, "down")
			return true
		}
	case mods == ui.Cmd && key == ui.KeyF:
		if hasTab && !m.effectiveChatPeek(ts, tab) && m.searchActiveHandled(ts, tab) {
			return true
		}
	}
	return false
}

func (m *Model) searchActiveHandled(ts *taskState, tab Tab) bool {
	if m.hooks.TerminalSearch == nil {
		return false
	}
	return m.hooks.TerminalSearch(m.app, ts.taskID, tab.ID, m.selectedLeaf(ts, tab))
}
