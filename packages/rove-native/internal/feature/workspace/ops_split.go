package workspace

import (
	"context"
	"fmt"
	"time"

	"rove-native/internal/i18n"
)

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
	before := m.activeLeaf(ts, tab)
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
					keep := reply.Split.ActiveLeafID
					if before != leaf {
						for _, id := range splitLeavesOrdered(reply.Split) {
							if id == before {
								keep = before
								break
							}
						}
					}
					cur.SelLeaf.Set(keep)
				}
				m.refreshTask(cur, true)
			}
		})
	}()
}

func (m *Model) resetLeafRequest(ts *taskState, tab Tab) {
	leaf := m.selectedLeaf(ts, tab)
	m.askConfirm(
		i18n.Peek("workspace.resetTitle"),
		i18n.Peek("workspace.resetBody"),
		i18n.Peek("workspace.reset"),
		func() { m.resetLeaf(ts, tab, leaf) },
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
	resetting := func(on bool) {
		if m.hooks.TerminalResetting != nil {
			m.hooks.TerminalResetting(m.app, taskID, tabID, leaf, on)
		}
	}
	resetting(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply splitReply
		err := m.do(ctx, "tab.split", args, &reply)
		m.dispatch(func() {
			if err != nil {
				resetting(false)
				m.fail(err)
				return
			}
			if cur := m.tasks[taskID]; cur != nil {
				m.refreshTask(cur, true)
			}
			if m.hooks.TerminalReattach != nil {
				m.hooks.TerminalReattach(m.app, taskID, tabID, leaf)
			}
			m.app.Post(func() { resetting(false) })
		})
	}()
}
