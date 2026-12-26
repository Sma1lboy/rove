package toolcard

import "rove-native/internal/i18n"

func init() {
	i18n.Register("toolcard", zh, en)
}

var zh = map[string]string{
	"toolcard.running":  "运行中…",
	"toolcard.declined": "已拒绝",
}

var en = map[string]string{
	"toolcard.running":  "Running…",
	"toolcard.declined": "Declined",
}
