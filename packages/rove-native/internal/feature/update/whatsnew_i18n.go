package update

import "rove-native/internal/i18n"

func init() {
	i18n.Register("whatsnew", whatsNewZh, whatsNewEn)
}

var whatsNewZh = map[string]string{
	"whatsnew.title":       "更新内容",
	"whatsnew.keys":        "q / esc 继续",
	"whatsnew.upgraded":    "Rove 已从 v{from} 更新到 v{to}，本次变更如下。",
	"whatsnew.loading":     "正在加载发布说明……",
	"whatsnew.unavailable": "无法加载发布说明 —— 请检查网络连接，或到 GitHub 上查看。",
	"whatsnew.continue":    "继续",
	"whatsnew.openRelease": "打开发布说明",
}

var whatsNewEn = map[string]string{
	"whatsnew.title":       "What's new",
	"whatsnew.keys":        "q / esc continue",
	"whatsnew.upgraded":    "You're now on Rove v{to}, up from v{from}. Here's what changed.",
	"whatsnew.loading":     "Loading release notes...",
	"whatsnew.unavailable": "Could not load the release notes — check your connection, or read them on GitHub.",
	"whatsnew.continue":    "Continue",
	"whatsnew.openRelease": "Open release notes",
}
