package workspace

import (
	"context"
	"time"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type batchTabsReply struct {
	TabsByTask map[string][]Tab `json:"tabsByTask"`
}

type SidebarPane struct {
	TaskID string
	TabID  string
	LeafID string
	Label  string
	Active bool
}

func (m *Model) prefetchSidebarTabs(ids []string) {
	if !m.app.IsOpen() || m.sidebarFetching {
		return
	}
	if m.sidebarTried == nil {
		m.sidebarTried = map[string]bool{}
	}
	need := make([]string, 0, 64)
	for _, id := range ids {
		if id == "" || m.sidebarTried[id] {
			continue
		}
		if ts := m.tasks[id]; ts != nil {
			continue
		}
		m.sidebarTried[id] = true
		need = append(need, id)
		if len(need) >= 200 {
			break
		}
	}
	if len(need) == 0 {
		return
	}
	m.sidebarFetching = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply batchTabsReply
		err := m.do(ctx, "tasks.tabs", map[string]any{"taskIds": need}, &reply)
		m.dispatch(func() {
			m.sidebarFetching = false
			if err != nil {
				return
			}
			if m.sidebarTabs == nil {
				m.sidebarTabs = map[string][]Tab{}
			}
			for id, tabs := range reply.TabsByTask {
				m.sidebarTabs[id] = tabs
			}
			m.SidebarRev.Set(m.SidebarRev.Peek() + 1)
		})
	}()
}

func (m *Model) sidebarTabsFor(taskID string) []Tab {
	if ts := m.tasks[taskID]; ts != nil {
		return ts.Tabs.Get()
	}
	m.SidebarRev.Get()
	return m.sidebarTabs[taskID]
}

func SidebarPanes(app *state.App, r *feature.Registry, taskIDs []string) map[string][]SidebarPane {
	m := managerFor(app, r)
	m.prefetchSidebarTabs(taskIDs)
	out := map[string][]SidebarPane{}
	selectedTask := app.Selected.Get()
	for _, id := range taskIDs {
		tabs := m.sidebarTabsFor(id)
		if len(tabs) == 0 {
			continue
		}
		var activeTab, activeLeaf string
		if id == selectedTask {
			if ts := m.tasks[id]; ts != nil {
				activeTab = ts.SelTab.Get()
				if t, ok := m.findTab(ts, activeTab); ok {
					activeLeaf = m.activeLeaf(ts, t)
				}
			}
		}
		for _, tab := range tabs {
			if tab.Split == nil || !tab.IsSplit() {
				continue
			}
			names := leafNames(tab)
			for _, leaf := range tab.Leaves() {
				label := names[leaf.ID]
				if label == "" {
					label = leaf.ID
				}
				out[id] = append(out[id], SidebarPane{
					TaskID: id,
					TabID:  tab.ID,
					LeafID: leaf.ID,
					Label:  label,
					Active: tab.ID == activeTab && leaf.ID == activeLeaf,
				})
			}
		}
	}
	return out
}

func (m *Model) taskStateWithCache(taskID string) *taskState {
	ts := m.tasks[taskID]
	if ts == nil {
		ts = m.taskState(taskID)
		if cached := m.sidebarTabs[taskID]; len(cached) > 0 {
			ts.tabs = cached
			ts.Tabs.Set(cached)
			m.syncTabs(ts, cached)
		}
	}
	return ts
}

func SidebarPaneSelect(app *state.App, r *feature.Registry, taskID, tabID, leafID string) {
	m := managerFor(app, r)
	ts := m.taskStateWithCache(taskID)
	m.enterTask(ts)
	app.Select(taskID)
	if t, ok := m.findTab(ts, tabID); ok {
		ts.pendingSelect, ts.pendingLeaf = "", ""
		m.selectTab(ts, tabID)
		if leafID == "" || !t.HasLeaf(leafID) {
			leafID = m.activeLeaf(ts, t)
		}
		m.setLeaf(ts, t, leafID)
	} else {
		ts.pendingSelect, ts.pendingLeaf = tabID, leafID
		if !ts.fetching {
			m.refreshTask(ts, true)
		}
	}
	m.notifySelected(ts)
}

func SidebarPaneRename(app *state.App, r *feature.Registry, taskID, tabID, leafID string) {
	m := managerFor(app, r)
	ts := m.taskStateWithCache(taskID)
	if t, ok := m.findTab(ts, tabID); ok {
		m.openRenameLeaf(ts, t, leafID)
	}
}

func SidebarPaneClose(app *state.App, r *feature.Registry, taskID, tabID, leafID string) {
	m := managerFor(app, r)
	ts := m.taskStateWithCache(taskID)
	if t, ok := m.findTab(ts, tabID); ok {
		m.closeLeafRequest(ts, t, leafID)
	}
}
