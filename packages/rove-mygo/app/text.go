package main

import (
	"strings"

	"github.com/egoist/mygo"
)

var words = map[string][2]string{
	"unreachable": {"连不上 Rove", "Cannot reach Rove"},
	"noRove":      {"没找到 rove 命令。装好 rove 再打开。", "The rove command was not found. Install Rove, then open this app again."},
	"failed":      {"rove --web 启动失败：", "rove --web did not start: "},
	"silent":      {"rove --web 45 秒内没有启动好。", "rove --web was not ready within 45 seconds."},
	"demo":        {"看演示数据", "Open the demo"},
	"quit":        {"退出", "Quit"},
}

func locale() string { return env("ROVE_MYGO_LANG", mygo.App.Locale()) }

func say(key string) string {
	if strings.HasPrefix(locale(), "zh") {
		return words[key][0]
	}
	return words[key][1]
}
