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
	"shell.close":              "关闭",
	"shell.cmdToggleSidebar":   "收起/展开侧栏",
	"shell.paletteLabel":       "命令",
	"shell.palettePlaceholder": "搜索命令…",
	"shell.paletteEmpty":       "没有匹配的命令",
	"shell.launchTitle":        "无法启动 Rove",
	"shell.launchHint":         "请安装 rove 命令行工具，或设置 ROVE_NATIVE_URL 指向已有的 bridge。",
}

var en = map[string]string{
	"shell.cmdPalette":         "Command palette",
	"shell.sidebarCollapse":    "Collapse sidebar",
	"shell.sidebarExpand":      "Expand sidebar",
	"shell.panelClose":         "Close panel",
	"shell.close":              "Close",
	"shell.cmdToggleSidebar":   "Toggle sidebar",
	"shell.paletteLabel":       "Commands",
	"shell.palettePlaceholder": "Search commands…",
	"shell.paletteEmpty":       "No commands match",
	"shell.launchTitle":        "Could not start Rove",
	"shell.launchHint":         "Install the rove CLI, or set ROVE_NATIVE_URL to an existing bridge.",
}
