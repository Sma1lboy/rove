package workspace

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func registerCommands(r *feature.Registry) {
	cmd := func(id string, title func() string, keywords string, shortcut ui.KeyShortcut, run func(*Model)) {
		r.AddCommand(feature.Command{
			ID:       id,
			Title:    title,
			Keywords: keywords,
			Shortcut: shortcut,
			Run:      func(app *state.App) { run(managerFor(app, r)) },
		})
	}
	cmd("workspace.newEngine", func() string { return i18n.T("workspace.newEngine") }, "new tab engine chat 新建 引擎", ui.KeyShortcut{}, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.newTab(ts, "engine")
		}
	})
	cmd("workspace.newShell", func() string { return i18n.T("workspace.newShell") }, "new tab shell terminal 新建 终端", ui.KeyShortcut{}, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.newTab(ts, "shell")
		}
	})
	cmd("workspace.tabRename", func() string { return i18n.T("workspace.renameTab") }, "rename tab pane f2 重命名", ui.KeyShortcut{Key: ui.KeyF2}, func(m *Model) { m.renameActive() })
	cmd("workspace.tabClose", func() string { return i18n.T("workspace.closeTab") }, "close tab 关闭 标签", ui.KeyShortcut{}, func(m *Model) { m.closeActiveTab() })
	cmd("workspace.tabNext", func() string { return i18n.T("workspace.tabNext") }, "next tab 下一个 标签", ui.KeyShortcut{Mods: ui.Ctrl, Key: ui.KeyBracketRight}, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.stepTab(ts, 1)
		}
	})
	cmd("workspace.tabPrev", func() string { return i18n.T("workspace.tabPrev") }, "previous tab 上一个 标签", ui.KeyShortcut{Mods: ui.Ctrl, Key: ui.KeyBracketLeft}, func(m *Model) {
		if ts := m.currentTask(); ts != nil {
			m.stepTab(ts, -1)
		}
	})
	cmd("workspace.splitRight", func() string { return i18n.T("workspace.splitRight") }, "split right pane 向右 分屏", ui.KeyShortcut{Mods: ui.Ctrl, Key: ui.KeyBackslash}, func(m *Model) { m.splitActive("right") })
	cmd("workspace.splitDown", func() string { return i18n.T("workspace.splitDown") }, "split down pane 向下 分屏", ui.KeyShortcut{Mods: ui.Ctrl, Key: ui.KeyEqual}, func(m *Model) { m.splitActive("down") })
	cmd("workspace.paneNext", func() string { return i18n.T("workspace.paneNext") }, "focus next pane 下一格 分屏", ui.KeyShortcut{Key: ui.KeyF3}, func(m *Model) { m.cycleActiveLeaf() })
	cmd("workspace.paneClose", func() string { return i18n.T("workspace.closePane") }, "close pane 关闭 分屏", ui.KeyShortcut{}, func(m *Model) { m.closeActiveLeaf() })
	cmd("workspace.find", func() string { return i18n.T("workspace.searchTerminal") }, "search terminal find 搜索", ui.KeyShortcut{Mods: ui.Cmd, Key: ui.KeyF}, func(m *Model) { m.searchActive() })
	cmd("workspace.reset", func() string { return i18n.T("workspace.reset") }, "reset terminal f5 重置 终端", ui.KeyShortcut{Key: ui.KeyF5}, func(m *Model) { m.resetActive() })
	cmd("workspace.chat", func() string { return i18n.T("workspace.chat") }, "chat transcript view 对话", ui.KeyShortcut{}, func(m *Model) { m.toggleChatActive() })
}
