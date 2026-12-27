package update

import "rove-native/internal/i18n"

func init() {
	i18n.Register("whatsnew", whatsNewZh, whatsNewEn)
}

var whatsNewZh = map[string]string{
	"whatsnew.title":         "更新内容",
	"whatsnew.keys":          "q / esc",
	"whatsnew.close":         "关闭",
	"whatsnew.upgraded":      "Rove 已从 v{from} 更新到 v{to}，本次变更如下。",
	"whatsnew.loading":       "正在加载发布说明……",
	"whatsnew.unavailable":   "无法加载发布说明 —— 请检查网络连接，或到 GitHub 上查看。",
	"whatsnew.continue":      "继续",
	"whatsnew.openRelease":   "打开发布说明",
	"whatsnew.otherClients":  "本版本还有 {count} 条其他客户端的更新",
	"whatsnew.scope.ios":     "手机与 iPhone 应用",
	"whatsnew.scope.web":     "网页端",
	"whatsnew.scope.tui":     "终端（TUI）",
	"whatsnew.scope.cli":     "命令行",
	"whatsnew.scope.daemon":  "后台服务",
	"whatsnew.scope.android": "Android 应用",
	"whatsnew.scope.other":   "其他",
}

var whatsNewEn = map[string]string{
	"whatsnew.title":         "What's new",
	"whatsnew.keys":          "q / esc",
	"whatsnew.close":         "Close",
	"whatsnew.upgraded":      "You're now on Rove v{to}, up from v{from}. Here's what changed.",
	"whatsnew.loading":       "Loading release notes...",
	"whatsnew.unavailable":   "Could not load the release notes — check your connection, or read them on GitHub.",
	"whatsnew.continue":      "Continue",
	"whatsnew.openRelease":   "Open release notes",
	"whatsnew.otherClients":  "Also in this release: {count} for other clients",
	"whatsnew.scope.ios":     "Phone & iPhone app",
	"whatsnew.scope.web":     "Web",
	"whatsnew.scope.tui":     "Terminal (TUI)",
	"whatsnew.scope.cli":     "Command line",
	"whatsnew.scope.daemon":  "Background service",
	"whatsnew.scope.android": "Android app",
	"whatsnew.scope.other":   "Other",
}
