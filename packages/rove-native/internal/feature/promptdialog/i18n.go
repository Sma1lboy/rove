package promptdialog

import "rove-native/internal/i18n"

func init() {
	i18n.Register("prompt", zh, en)
}

var zh = map[string]string{
	"prompt.submit":  "提交",
	"prompt.input":   "输入",
	"prompt.cancel":  "取消",
	"prompt.sending": "正在提交…",
}

var en = map[string]string{
	"prompt.submit":  "submit",
	"prompt.input":   "input",
	"prompt.cancel":  "Cancel",
	"prompt.sending": "Submitting…",
}
