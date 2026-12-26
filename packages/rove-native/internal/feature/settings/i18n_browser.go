package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.browser", zhBrowser, enBrowser)
}

var zhBrowser = map[string]string{
	"settings.browser.unsupported": "浏览器 Cookie 导入依赖 Rove Desktop 的内置浏览器，原生客户端暂不支持。",
	"settings.browser.note":        "浏览器 Cookie 导入依赖 Rove Desktop 的内置浏览器，原生客户端暂不支持。",
}

var enBrowser = map[string]string{
	"settings.browser.unsupported": "Browser cookie import depends on Rove Desktop's embedded browser; it is not available in the native client.",
	"settings.browser.note":        "Browser cookie import depends on Rove Desktop's embedded browser; it is not available in the native client.",
}
