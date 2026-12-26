package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.mods", zhMods, enMods)
}

var zhMods = map[string]string{
	"settings.mods.installed":          "已安装",
	"settings.mods.builtin":            "内置",
	"settings.mods.market":             "模组市场",
	"settings.mods.marketOffline":      "连不上 GitHub 搜索，只列出了 Rove 官方的模组。",
	"settings.mods.marketEmpty":        "没有可安装的模组。",
	"settings.mods.installedTag":       "已安装",
	"settings.mods.review":             "查看并安装",
	"settings.mods.byRove":             "Rove 官方",
	"settings.mods.stars":              "★ {stars}",
	"settings.mods.enabled":            "启用 {name}",
	"settings.mods.none":               "还没有安装模组。",
	"settings.mods.remove":             "移除",
	"settings.mods.removeAsk":          "移除 {name}？",
	"settings.mods.removeLinkedAsk":    "取消链接 {name}？文件会保留。",
	"settings.mods.install":            "从 GitHub 安装",
	"settings.mods.installPlaceholder": "owner/repo",
	"settings.mods.installAsk":         "安装 {spec}？它会克隆仓库并运行构建命令。",
	"settings.mods.installAction":      "安装",
	"settings.mods.installTitle":       "安装模组",
	"settings.mods.linked":             "已链接",
	"settings.mods.unsupported":        "平台不支持",
	"settings.mods.updateAvailable":    "有更新",
	"settings.mods.specInvalid":        "请输入 owner/repo 格式。",
	"settings.mods.version":            "版本 {version}",
	"settings.mods.platformBad":        "平台不支持",
	"settings.mods.enableLabel":        "启用或停用 {name}",
}

var enMods = map[string]string{
	"settings.mods.installed":          "Installed",
	"settings.mods.builtin":            "Built in",
	"settings.mods.market":             "Mod market",
	"settings.mods.marketOffline":      "GitHub search is unreachable, so only Rove's own mods are listed.",
	"settings.mods.marketEmpty":        "No mods to install.",
	"settings.mods.installedTag":       "Installed",
	"settings.mods.review":             "Review install",
	"settings.mods.byRove":             "by Rove",
	"settings.mods.stars":              "★ {stars}",
	"settings.mods.enabled":            "Enable {name}",
	"settings.mods.none":               "No mods installed yet.",
	"settings.mods.remove":             "Remove",
	"settings.mods.removeAsk":          "Remove {name}?",
	"settings.mods.removeLinkedAsk":    "Unlink {name}? Files stay.",
	"settings.mods.install":            "Install from GitHub",
	"settings.mods.installPlaceholder": "owner/repo",
	"settings.mods.installAsk":         "Install {spec}? It clones the repo and runs build commands.",
	"settings.mods.installAction":      "Install",
	"settings.mods.installTitle":       "Install mod",
	"settings.mods.linked":             "Linked",
	"settings.mods.unsupported":        "Unsupported platform",
	"settings.mods.updateAvailable":    "Update available",
	"settings.mods.specInvalid":        "Enter an owner/repo spec.",
	"settings.mods.version":            "Version {version}",
	"settings.mods.platformBad":        "Unsupported platform",
	"settings.mods.enableLabel":        "Enable or disable {name}",
}
