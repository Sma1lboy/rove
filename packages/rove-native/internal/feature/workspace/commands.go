package workspace

import (
	"strconv"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func registerCommands(r *feature.Registry) {
	cmd := func(id string, title func() string, keywords string, bindings []string, live func(*Model) bool, run func(*Model)) {
		var liveFn func(*state.App) bool
		if live != nil {
			liveFn = func(app *state.App) bool { return live(managerFor(app, r)) }
		}
		r.AddCommand(feature.Command{
			ID:       id,
			Title:    title,
			Keywords: keywords,
			Bindings: bindings,
			Live:     liveFn,
			Run:      func(app *state.App) { run(managerFor(app, r)) },
		})
	}
	cmd("workspace.newEngine", func() string { return i18n.T("workspace.newEngine") }, "new tab engine chat 新建 引擎", nil, nil, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.newTab(ts, "engine")
		}
	})
	cmd("workspace.newShell", func() string { return i18n.T("workspace.newShell") }, "new tab shell terminal 新建 终端", nil, nil, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.newTab(ts, "shell")
		}
	})
	cmd("workspace.tabRename", func() string { return i18n.T("workspace.renameTab") }, "rename tab pane f2 重命名", []string{"chat.tab.rename", "workspace.split.rename"}, func(m *Model) bool {
		ts := m.currentTask()
		if ts == nil {
			return false
		}
		tab, ok := m.selected(ts)
		return ok && !tab.IsSplit()
	}, func(m *Model) { m.renameActive() })
	cmd("workspace.tabClose", func() string { return i18n.T("workspace.closeTab") }, "close tab 关闭 标签", []string{"chat.tab.close"}, func(m *Model) bool {
		ts := m.currentTask()
		if ts == nil {
			return false
		}
		tab, ok := m.selected(ts)
		return ok && !tab.IsSplit()
	}, func(m *Model) { m.closeActiveTab() })
	cmd("workspace.tabNext", func() string { return i18n.T("workspace.tabNext") }, "next tab 下一个 标签", []string{"chat.tab.cycle-next"}, func(m *Model) bool { return m.hasTabs() }, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.stepTab(ts, 1)
		}
	})
	cmd("workspace.tabPrev", func() string { return i18n.T("workspace.tabPrev") }, "previous tab 上一个 标签", []string{"chat.tab.cycle-prev"}, func(m *Model) bool { return m.hasTabs() }, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.stepTab(ts, -1)
		}
	})
	cmd("workspace.splitRight", func() string { return i18n.T("workspace.splitRight") }, "split right pane 向右 分屏", []string{"workspace.split.right"}, func(m *Model) bool {
		ts := m.currentTask()
		if ts == nil {
			return false
		}
		_, ok := m.selected(ts)
		return ok
	}, func(m *Model) { m.splitActive("right") })
	cmd("workspace.splitDown", func() string { return i18n.T("workspace.splitDown") }, "split down pane 向下 分屏", []string{"workspace.split.down"}, func(m *Model) bool {
		ts := m.currentTask()
		if ts == nil {
			return false
		}
		_, ok := m.selected(ts)
		return ok
	}, func(m *Model) { m.splitActive("down") })
	cmd("workspace.paneNext", func() string { return i18n.T("workspace.paneNext") }, "focus next pane 下一格 分屏", []string{"workspace.split.focus-next"}, func(m *Model) bool { return m.activeIsSplit() }, func(m *Model) { m.cycleActiveLeaf() })
	cmd("workspace.paneClose", func() string { return i18n.T("workspace.closePane") }, "close pane 关闭 分屏", []string{"workspace.split.close"}, func(m *Model) bool { return m.activeIsSplit() }, func(m *Model) { m.closeActiveLeaf() })
	cmd("workspace.find", func() string { return i18n.T("workspace.searchTerminal") }, "search terminal find 搜索", nil, nil, func(m *Model) { m.searchActive() })
	cmd("workspace.pageUp", func() string { return i18n.T("workspace.pageUp") }, "scroll up page 向上翻页", []string{"terminal.scroll-up"}, nil, func(m *Model) { m.pageActive(-1) })
	cmd("workspace.pageDown", func() string { return i18n.T("workspace.pageDown") }, "scroll down page 向下翻页", []string{"terminal.scroll-down"}, nil, func(m *Model) { m.pageActive(1) })
	cmd("workspace.chat", func() string { return i18n.T("workspace.chat") }, "chat transcript view 对话", nil, nil, func(m *Model) { m.toggleChatActive() })
	cmd("workspace.reset", func() string { return i18n.T("workspace.resetTerminal") }, "reset terminal f5 重置 终端", []string{"terminal.reset"}, nil, func(m *Model) { m.resetActive() })
	r.AddCommand(feature.Command{
		ID:       "workspace.tabGoto",
		Title:    func() string { return i18n.T("workspace.tabGoto") },
		Keywords: "goto tab number 跳转 标签",
		Bindings: []string{"chat.tab.goto"},
		Live:     func(app *state.App) bool { return managerFor(app, r).hasTabs() },
		RunChord: func(app *state.App, chord string) {
			m := managerFor(app, r)
			ts := m.currentTask()
			if ts == nil {
				return
			}
			key := chord
			if idx := strings.LastIndex(key, "+"); idx >= 0 {
				key = key[idx+1:]
			}
			slot, err := strconv.Atoi(strings.TrimPrefix(key, "cmd+"))
			if err != nil || slot < 1 || slot > 9 || slot > len(ts.tabs) {
				return
			}
			m.selectTab(ts, ts.tabs[slot-1].ID)
		},
	})
}

func (m *Model) activeIsSplit() bool {
	ts := m.currentTask()
	if ts == nil {
		return false
	}
	tab, ok := m.selected(ts)
	return ok && tab.IsSplit()
}

func (m *Model) hasTabs() bool {
	ts := m.currentTask()
	return ts != nil && len(ts.tabs) > 0
}
