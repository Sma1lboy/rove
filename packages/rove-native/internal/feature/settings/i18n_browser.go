package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.browser", zhBrowser, enBrowser)
}

var zhBrowser = map[string]string{
	"settings.browser.note":               "这个客户端还不能从其他浏览器导入 Cookie。可以在内置浏览器里直接登录网站，登录态会保留。",
	"settings.browser.loadFailed":         "没能读取：{error}",
	"settings.browser.groupSources":       "从本机浏览器导入登录态",
	"settings.browser.importRowLabel":     "本机浏览器",
	"settings.browser.groupData":          "内置浏览器数据",
	"settings.browser.groupDataHint":      "Cookie 仅保存在 Rove Desktop 的本地独立会话中，不会写入日志或同步到外部。",
	"settings.browser.savedLabel":         "已保存的 Cookie",
	"settings.browser.savedCount":         "{count} 条 Cookie，覆盖 {domains} 个站点",
	"settings.browser.savedCountOne":      "1 条 Cookie，覆盖 1 个站点",
	"settings.browser.savedNone":          "暂未保存 Cookie",
	"settings.browser.savedSitesSample":   "包含 {sites}",
	"settings.browser.savedSitesMore":     "包含 {sites} 等共 {more} 个更多站点",
	"settings.browser.clearLabel":         "清除内置浏览器 Cookie",
	"settings.browser.clearHint":          "退出 Rove 内置浏览器中所有站点的登录状态，便于重新干净导入。",
	"settings.browser.clearButton":        "清除 Cookie",
	"settings.browser.clearing":           "清除中…",
	"settings.browser.clearConfirmTitle":  "清除内置浏览器的所有 Cookie？",
	"settings.browser.clearConfirmBody":   "这会删除 Rove Desktop 内置浏览器中保存的全部 Cookie，并退出对应站点的登录态。不会影响你的系统浏览器。",
	"settings.browser.clearConfirmAction": "确认清除",
	"settings.browser.clearedToast":       "已清除内置浏览器中的 {count} 条 Cookie。",
	"settings.browser.clearedToastOne":    "已清除内置浏览器中的 1 条 Cookie。",
	"settings.browser.clearedToastEmpty":  "内置浏览器中暂无可清除的 Cookie。",
	"settings.browser.clearFailed":        "清除 Cookie 失败：{error}",
}

var enBrowser = map[string]string{
	"settings.browser.note":               "This client can't import cookies from other browsers yet. Sign in to sites in the embedded browser instead; it keeps you signed in.",
	"settings.browser.loadFailed":         "Couldn't load this: {error}",
	"settings.browser.groupSources":       "Import from local browsers",
	"settings.browser.importRowLabel":     "Local browsers",
	"settings.browser.groupData":          "Embedded browser data",
	"settings.browser.groupDataHint":      "Cookies stay local in Rove Desktop's isolated session and are never synced or logged.",
	"settings.browser.savedLabel":         "Saved cookies",
	"settings.browser.savedCount":         "{count} cookies across {domains} sites",
	"settings.browser.savedCountOne":      "1 cookie on 1 site",
	"settings.browser.savedNone":          "No cookies stored yet",
	"settings.browser.savedSitesSample":   "Including {sites}",
	"settings.browser.savedSitesMore":     "Including {sites} and {more} more",
	"settings.browser.clearLabel":         "Clear embedded browser cookies",
	"settings.browser.clearHint":          "Sign out of all sites in Rove's embedded browser before starting fresh or re-importing.",
	"settings.browser.clearButton":        "Clear cookies",
	"settings.browser.clearing":           "Clearing…",
	"settings.browser.clearConfirmTitle":  "Clear all embedded browser cookies?",
	"settings.browser.clearConfirmBody":   "This removes all cookies stored in Rove Desktop's embedded browser and signs you out of those sites. Your system browsers are not affected.",
	"settings.browser.clearConfirmAction": "Clear cookies",
	"settings.browser.clearedToast":       "Cleared {count} cookies from Rove's embedded browser.",
	"settings.browser.clearedToastOne":    "Cleared 1 cookie from Rove's embedded browser.",
	"settings.browser.clearedToastEmpty":  "Embedded browser cookies were already empty.",
	"settings.browser.clearFailed":        "Couldn't clear browser cookies: {error}",
}
