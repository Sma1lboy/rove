package files

import "rove-native/internal/i18n"

func init() {
	i18n.Register("files.background", map[string]string{
		"files.background.title":     "后台命令",
		"files.background.stop":      "停止",
		"files.background.completed": "已完成",
		"files.background.exit":      "退出码 %d",
		"files.background.stopped":   "已停止",
		"files.background.ended":     "已结束",
		"files.background.noOutput":  "还没有输出",
	}, map[string]string{
		"files.background.title":     "Background commands",
		"files.background.stop":      "Stop",
		"files.background.completed": "done",
		"files.background.exit":      "exit %d",
		"files.background.stopped":   "stopped",
		"files.background.ended":     "ended",
		"files.background.noOutput":  "No output yet",
	})
}
