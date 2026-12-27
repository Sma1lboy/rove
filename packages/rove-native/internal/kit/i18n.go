package kit

import "rove-native/internal/i18n"

func init() {
	i18n.Register("kit",
		map[string]string{
			"kit.notConnected": "没有连上 rove，正在重连（连上后这里会自动刷新）",
			"kit.cancel":       "取消",
			"kit.close":        "关闭",
			"kit.retry":        "重试",
			"kit.timeout":      "请求超时",
		},
		map[string]string{
			"kit.notConnected": "Not connected to rove — reconnecting (the view refreshes on its own)",
			"kit.cancel":       "Cancel",
			"kit.close":        "Close",
			"kit.retry":        "Retry",
			"kit.timeout":      "Request timed out",
		})
}
