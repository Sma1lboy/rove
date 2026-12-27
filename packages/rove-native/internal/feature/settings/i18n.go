package settings

import (
	"strings"

	"rove-native/internal/i18n"
)

func init() {
	i18n.Register("settings", zh, en)
}

func tr(key string) func() string {
	return func() string { return i18n.T(key) }
}

func tf(key string, pairs ...string) string {
	s := i18n.T(key)
	for i := 0; i+1 < len(pairs); i += 2 {
		s = strings.ReplaceAll(s, "{"+pairs[i]+"}", pairs[i+1])
	}
	return s
}

func tr0(key string) string {
	if key == "" {
		return ""
	}
	return i18n.T(key)
}

func tfp(key string, pairs ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(pairs); i += 2 {
		s = strings.ReplaceAll(s, "{"+pairs[i]+"}", pairs[i+1])
	}
	return s
}

var zh = map[string]string{
	"settings.title":                 "设置",
	"settings.back":                  "返回会话",
	"settings.searchTitle":           "搜索结果",
	"settings.searchCount":           "{count} 项结果",
	"settings.searchOne":             "1 项结果",
	"settings.searchClear":           "清除搜索",
	"settings.search":                "搜索设置",
	"settings.searchEmpty":           "没有匹配「{query}」的设置。",
	"settings.loading":               "正在加载设置…",
	"settings.loadFailed":            "加载设置失败：{error}",
	"settings.retry":                 "重试",
	"settings.close":                 "关闭",
	"settings.cancel":                "取消",
	"settings.save":                  "保存",
	"settings.reset":                 "恢复默认",
	"settings.confirm":               "确定",
	"settings.notSaved":              "没有保存：{error}",
	"settings.groupPrefs":            "偏好",
	"settings.groupAgents":           "智能体与工具",
	"settings.groupMore":             "更多",
	"settings.section.general":       "通用",
	"settings.section.appearance":    "外观",
	"settings.section.browser":       "浏览器",
	"settings.section.notifications": "通知",
	"settings.section.keys":          "快捷键",
	"settings.section.engines":       "引擎",
	"settings.section.voice":         "语音",
	"settings.section.connectors":    "连接器",
	"settings.section.mods":          "模组",
	"settings.section.machines":      "电脑",
	"settings.section.about":         "关于",
	"settings.section.feedback":      "反馈",
	"settings.section.dev":           "开发",
	"settings.desc.general":          "语言、布局，以及 Rove 在哪里打开文件、创建 worktree。",
	"settings.desc.appearance":       "主题、颜色，以及会话和面板的外观。",
	"settings.desc.browser":          "从本机浏览器导入 Cookie 到 Rove 桌面端的内置浏览器。",
	"settings.desc.notifications":    "会话完成或需要你时，Rove 怎么提醒。",
	"settings.desc.keys":             "在你自己的文件里重绑快捷键，以及前缀引导的行为。",
	"settings.desc.engines":          "Rove 能启动的编码智能体，以及它如何接入它们。",
	"settings.desc.voice":            "口述：把你说的话变成提示词的识别器。",
	"settings.desc.connectors":       "从你的工具、聊天和设备接着工作。",
	"settings.desc.mods":             "安装和管理 Rove 模组。",
	"settings.desc.machines":         "添加电脑，查看每台机器的连接和登录。",
	"settings.desc.about":            "版本、更新，以及此浏览器。",
	"settings.desc.feedback":         "给 Rove 团队留一条意见。",
	"settings.desc.dev":              "实验开关、重启和重置。",
}

var en = map[string]string{
	"settings.title":                 "Settings",
	"settings.back":                  "Back to sessions",
	"settings.searchTitle":           "Search results",
	"settings.searchCount":           "{count} results",
	"settings.searchOne":             "1 result",
	"settings.searchClear":           "Clear search",
	"settings.search":                "Search settings",
	"settings.searchEmpty":           "No settings match \"{query}\".",
	"settings.loading":               "Loading settings…",
	"settings.loadFailed":            "Couldn't load settings: {error}",
	"settings.retry":                 "Retry",
	"settings.close":                 "Close",
	"settings.cancel":                "Cancel",
	"settings.save":                  "Save",
	"settings.reset":                 "Reset",
	"settings.confirm":               "Confirm",
	"settings.notSaved":              "Not saved: {error}",
	"settings.groupPrefs":            "Preferences",
	"settings.groupAgents":           "Agents and tools",
	"settings.groupMore":             "More",
	"settings.section.general":       "General",
	"settings.section.appearance":    "Appearance",
	"settings.section.browser":       "Browser",
	"settings.section.notifications": "Notifications",
	"settings.section.keys":          "Keybindings",
	"settings.section.engines":       "Engines",
	"settings.section.voice":         "Voice",
	"settings.section.connectors":    "Connectors",
	"settings.section.mods":          "Mods",
	"settings.section.machines":      "Computers",
	"settings.section.about":         "About",
	"settings.section.feedback":      "Feedback",
	"settings.section.dev":           "Dev",
	"settings.desc.general":          "Language, layout, and where Rove opens files and creates worktrees.",
	"settings.desc.appearance":       "Theme, colours, and how sessions and panes look.",
	"settings.desc.browser":          "Import cookies from your local browsers into Rove Desktop's embedded browser.",
	"settings.desc.notifications":    "When Rove tells you a session finished or needs you.",
	"settings.desc.keys":             "Rebind chords in your own file, and how the prefix guide behaves.",
	"settings.desc.engines":          "The coding agents Rove can start, and how it plugs into them.",
	"settings.desc.voice":            "Dictation: the recognizer that turns what you say into prompts.",
	"settings.desc.connectors":       "Work from your tools, chats and devices.",
	"settings.desc.mods":             "Install and manage Rove mods.",
	"settings.desc.machines":         "Add computers and check each machine's connection and sign-in.",
	"settings.desc.about":            "Versions, updates, and this client.",
	"settings.desc.feedback":         "Send a note to the Rove team.",
	"settings.desc.dev":              "Experimental switches, restarts and resets.",
}
