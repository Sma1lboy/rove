package widgets

import "rove-native/internal/i18n"

func init() {
	i18n.Register("widgets", zhWidgets, enWidgets)
}

var zhWidgets = map[string]string{
	"widgets.pageTitle":    "小组件",
	"widgets.sizes.small":  "小号",
	"widgets.sizes.medium": "中号",
	"widgets.sizes.large":  "大号",
	"widgets.sizes.lock":   "锁屏",
	"widgets.size":         "小组件尺寸",
	"widgets.synced":       "上次读取",
	"widgets.never":        "还没有",
	"widgets.stale":        "已过期",
	"widgets.refresh":      "刷新",
	"widgets.refreshing":   "读取中…",
	"widgets.syncedAt":     "{time} 同步",
	"widgets.failed":       "没读到新数据：{error}",
	"widgets.paused":       "这个 Mod 改了它运行的命令或要显示的内容，已停止同步。重新打开就是同意。",
	"widgets.none":         "这台电脑上还没有带 iPhone 小组件的 Mod。自己写一个，或让智能体来写，步骤见 docs.rove.run。",
	"widgets.addOnPhone":   "要添加它，请在 iPhone 的 Rove 里打开 设置 → 小组件。",
	"widgets.dialog":       "iPhone 小组件",
	"widgets.empty":        "还没有小组件。",
	"widgets.syncFailed":   "无法读取小组件：{error}",
}

var enWidgets = map[string]string{
	"widgets.pageTitle":    "Widgets",
	"widgets.sizes.small":  "Small",
	"widgets.sizes.medium": "Medium",
	"widgets.sizes.large":  "Large",
	"widgets.sizes.lock":   "Lock Screen",
	"widgets.size":         "Widget size",
	"widgets.synced":       "Last read",
	"widgets.never":        "Not yet",
	"widgets.stale":        "Out of date",
	"widgets.refresh":      "Refresh",
	"widgets.refreshing":   "Reading…",
	"widgets.syncedAt":     "Synced {time}",
	"widgets.failed":       "Couldn't read new data: {error}",
	"widgets.paused":       "This mod changed what it runs or shows, so it stopped syncing. Turn it on to allow that.",
	"widgets.none":         "No mod on this computer has an iPhone widget yet. Write one, or ask your agent to: docs.rove.run has the steps.",
	"widgets.addOnPhone":   "To add it, open Settings, Widgets in Rove on your iPhone.",
	"widgets.dialog":       "iPhone widget",
	"widgets.empty":        "No widgets yet.",
	"widgets.syncFailed":   "Could not read widgets: {error}",
}
