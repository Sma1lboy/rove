package workspace

import (
	"context"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/feature/terminal/tabdata"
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
	args := map[string]any{"taskId": taskID, "kind": kind}
	if kind == "engine" {
		args["latest"] = true
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply newTabReply
		err := m.do(ctx, "tab.new", args, &reply)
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
				m.RenameErr.Set(i18n.Peek("workspace.renameFailed") + tabdata.ErrorText(err))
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
	m.askConfirm(
		fmt.Sprintf(i18n.Peek("workspace.closeTabTitle"), tabLabelPeek(tab)),
		i18n.Peek("workspace.closeTabBody"),
		i18n.Peek("workspace.closeTab"),
		func() { m.closeTab(ts, tab.ID) },
	)
}

func (m *Model) row(taskID string) (bridge.TaskRow, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == taskID {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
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
