package composer

import "rove-native/internal/i18n"

func init() {
	i18n.Register("composer", zh, en)
}

var zh = map[string]string{
	"composer.commands":    "命令",
	"composer.attachments": "附件",
}

var en = map[string]string{
	"composer.commands":    "Commands",
	"composer.attachments": "Attachments",
}
