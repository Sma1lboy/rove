package promptdialog

import "rove-native/internal/i18n"

func init() {
	i18n.Register("prompt", zh, en)
}

var zh = map[string]string{
	"prompt.submit":  "确定",
	"prompt.cancel":  "取消",
	"prompt.sending": "正在提交…",
	"prompt.failed":  "提交失败：%s",
}

var en = map[string]string{
	"prompt.submit":  "OK",
	"prompt.cancel":  "Cancel",
	"prompt.sending": "Submitting…",
	"prompt.failed":  "Could not submit: %s",
}
