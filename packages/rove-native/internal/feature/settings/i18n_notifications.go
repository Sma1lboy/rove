package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.notifications", zhNotifications, enNotifications)
}

var zhNotifications = map[string]string{
	"settings.notifications.toast":              "Toast 弹窗",
	"settings.notifications.sound":              "声音",
	"settings.notifications.volume":             "提示音音量",
	"settings.notifications.crossTask":          "跨会话",
	"settings.notifications.finishedAlerts":     "回合完成",
	"settings.notifications.soundHint":          "提示音；你在别的标签页或应用里时，另发桌面通知",
	"settings.notifications.crossTaskHint":      "你已切走的会话也通知",
	"settings.notifications.finishedAlertsHint": "关闭后只有审批和错误会提醒；未读标记照常",
}

var enNotifications = map[string]string{
	"settings.notifications.toast":              "Toast",
	"settings.notifications.sound":              "Sound",
	"settings.notifications.volume":             "Chime volume",
	"settings.notifications.crossTask":          "Cross-session",
	"settings.notifications.finishedAlerts":     "Finished turns",
	"settings.notifications.soundHint":          "Chime, plus a desktop notification while you are in another tab or app",
	"settings.notifications.crossTaskHint":      "Also for a session you switched away from",
	"settings.notifications.finishedAlertsHint": "Off: only approvals and errors alert; the unread dot stays",
}
