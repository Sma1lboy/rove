package shell

import "rove-native/internal/i18n"

func init() {
	i18n.Register("app", appZh, appEn)
	i18n.Register("conn", connZh, connEn)
	i18n.Register("shell", zh, en)
}

var appZh = map[string]string{"app.name": "Rove"}
var appEn = map[string]string{"app.name": "Rove"}

var connZh = map[string]string{
	"conn.connecting": "连接中…",
	"conn.open":       "已连接",
	"conn.retrying":   "重连中…",
	"conn.signedOut":  "需要重新登录",
}

var connEn = map[string]string{
	"conn.connecting": "Connecting…",
	"conn.open":       "Connected",
	"conn.retrying":   "Reconnecting…",
	"conn.signedOut":  "Signed out",
}

var zh = map[string]string{
	"shell.cmdPalette":         "命令面板",
	"shell.sidebarCollapse":    "收起侧栏",
	"shell.sidebarExpand":      "展开侧栏",
	"shell.panelClose":         "关闭面板",
	"shell.panelExpand":        "展开面板",
	"shell.panelCollapse":      "收起面板",
	"shell.panelChat":          "对话",
	"shell.land":               "合入",
	"shell.landBottom":         "合入底部",
	"shell.landTooltip":        "合入这个会话",
	"shell.landConfirm":        "合入 %s？",
	"shell.landFailed":         "合入失败",
	"shell.skillCue":           "缺少技能",
	"shell.navBack":            "后退",
	"shell.navForward":         "前进",
	"shell.cancel":             "取消",
	"shell.thisComputer":       "这台电脑",
	"shell.switchComputer":     "切换电脑或配对另一台",
	"shell.close":              "关闭",
	"shell.cmdToggleSidebar":   "收起/展开侧栏",
	"shell.paletteLabel":       "命令",
	"shell.palettePlaceholder": "搜索命令…",
	"shell.launchTitle":        "无法启动 Rove",
	"shell.launchHint":         "请安装 rove 命令行工具，或设置 ROVE_NATIVE_URL 指向已有的 bridge。",
	"shell.inbox":              "收件箱 %d",
	"shell.navBots":            "Bot",
	"shell.navBeta":            "Beta",
	"shell.navKanban":          "看板",
	"shell.navRoutines":        "例行任务",
	"shell.navConnectors":      "连接器",
	"shell.navIssues":          "议题",
	"shell.navMods":            "模组",
	"shell.newTask":            "新建会话",
	"shell.notConnected":       "尚未连接到 Rove bridge",
	"shell.settings":           "设置",
	"shell.statusRetrying":     "重连中，第 %d 次",
	"shell.statusRetry":        "立即重试",
	"shell.statusConnecting":   "连接中",
	"shell.paletteSearch":      "搜索命令",
	"shell.paletteInput":       "输入操作名称或快捷键…",
	"shell.paletteEmpty":       "没有匹配的操作。请换个名称或清空筛选。",
	"shell.paletteSessions":    "会话",
	"shell.paletteCommands":    "命令",
	"shell.paletteHint":        "↑↓ 选择 · enter 执行 · esc 取消",
}

var en = map[string]string{
	"shell.cmdPalette":         "Command palette",
	"shell.sidebarCollapse":    "Collapse sidebar",
	"shell.sidebarExpand":      "Expand sidebar",
	"shell.panelClose":         "Close panel",
	"shell.panelExpand":        "Expand panel",
	"shell.panelCollapse":      "Collapse panel",
	"shell.panelChat":          "Chat",
	"shell.land":               "Land",
	"shell.landBottom":         "Land bottom",
	"shell.landTooltip":        "Land this session",
	"shell.landConfirm":        "Land %s?",
	"shell.landFailed":         "Could not land",
	"shell.skillCue":           "Skill missing",
	"shell.navBack":            "Back",
	"shell.navForward":         "Forward",
	"shell.cancel":             "Cancel",
	"shell.thisComputer":       "This computer",
	"shell.switchComputer":     "Switch computer or pair another",
	"shell.close":              "Close",
	"shell.cmdToggleSidebar":   "Toggle sidebar",
	"shell.paletteLabel":       "Commands",
	"shell.palettePlaceholder": "Search commands…",
	"shell.paletteEmpty":       "No matching actions. Try another name or clear the filter.",
	"shell.launchTitle":        "Could not start Rove",
	"shell.launchHint":         "Install the rove CLI, or set ROVE_NATIVE_URL to an existing bridge.",
	"shell.inbox":              "Inbox %d",
	"shell.navBots":            "Bot",
	"shell.navBeta":            "Beta",
	"shell.navKanban":          "Kanban",
	"shell.navRoutines":        "Routines",
	"shell.navConnectors":      "Connectors",
	"shell.navIssues":          "Issues",
	"shell.navMods":            "Mods",
	"shell.newTask":            "New session",
	"shell.notConnected":       "Not connected to the Rove bridge",
	"shell.settings":           "Settings",
	"shell.statusRetrying":     "Reconnecting, attempt %d",
	"shell.statusRetry":        "Retry now",
	"shell.statusConnecting":   "Connecting",
	"shell.paletteSearch":      "Search commands",
	"shell.paletteInput":       "Type an action name or chord…",
	"shell.paletteSessions":    "Sessions",
	"shell.paletteCommands":    "Commands",
	"shell.paletteHint":        "↑↓ select · enter run · esc cancel",
}
