package mods

import (
	"strings"

	"rove-native/internal/i18n"
)

func init() {
	i18n.Register("mods.shared", zh, en)
}

func format(key string, pairs ...string) string {
	text := i18n.T(key)
	for i := 0; i+1 < len(pairs); i += 2 {
		text = strings.ReplaceAll(text, "{"+pairs[i]+"}", pairs[i+1])
	}
	return text
}

func InstallCopy(spec string) (title, body, action string) {
	return format("mods.shared.installTitle", "spec", spec),
		i18n.T("mods.shared.installBody"),
		i18n.T("mods.shared.installAction")
}

func RemoveCopy(name string, linked bool) (title, body, action string) {
	bodyKey := "mods.shared.removeBody"
	if linked {
		bodyKey = "mods.shared.removeLinked"
	}
	return format("mods.shared.removeTitle", "name", name),
		i18n.T(bodyKey),
		i18n.T("mods.shared.removeAction")
}

func SpecInvalid() string {
	return i18n.T("mods.shared.specInvalid")
}

var zh = map[string]string{
	"mods.shared.installTitle":  "安装 {spec}？",
	"mods.shared.installBody":   "Rove 会克隆这个仓库，并运行清单里的构建命令。这些命令以你的身份运行，没有沙箱。",
	"mods.shared.installAction": "安装",
	"mods.shared.removeTitle":   "移除 {name}",
	"mods.shared.removeLinked":  "Rove 不再加载这个模组，它的目录原样保留。",
	"mods.shared.removeBody":    "Rove 不再加载这个模组，并删掉下载的那份副本。它的设置和保存的数据会保留。",
	"mods.shared.removeAction":  "移除",
	"mods.shared.specInvalid":   "请输入 owner/repo 或 owner/repo/目录 的格式。",
}

var en = map[string]string{
	"mods.shared.installTitle":  "Install {spec}?",
	"mods.shared.installBody":   "Rove clones the repository and runs the build commands in its manifest. They run as you, with nothing sandboxed.",
	"mods.shared.installAction": "Install",
	"mods.shared.removeTitle":   "Remove {name}",
	"mods.shared.removeLinked":  "Rove forgets this mod. Its folder stays where it is.",
	"mods.shared.removeBody":    "Rove forgets this mod and deletes the copy it downloaded. Its settings and saved data stay.",
	"mods.shared.removeAction":  "Remove",
	"mods.shared.specInvalid":   "Enter an owner/repo or owner/repo/folder spec.",
}
