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
			"kit.engineTitle":  "引擎、模型和强度",
			"kit.engine":       "引擎",
			"kit.model":        "模型",
			"kit.effort":       "推理强度",
			"kit.default":      "默认",
			"kit.back":         "← 返回",
			"kit.searchModel":  "搜索，或输入模型 ID",
			"kit.useModel":     "使用「{model}」",
			"kit.otherModel":   "输入模型 ID…",
			"kit.typeModel":    "输入模型 ID",
		},
		map[string]string{
			"kit.notConnected": "Not connected to rove — reconnecting (the view refreshes on its own)",
			"kit.cancel":       "Cancel",
			"kit.close":        "Close",
			"kit.retry":        "Retry",
			"kit.timeout":      "Request timed out",
			"kit.engineTitle":  "Engine, model and effort",
			"kit.engine":       "Engine",
			"kit.model":        "Model",
			"kit.effort":       "Effort",
			"kit.default":      "default",
			"kit.back":         "← Back",
			"kit.searchModel":  "Search or type a model ID",
			"kit.useModel":     "Use “{model}”",
			"kit.otherModel":   "Type a model ID…",
			"kit.typeModel":    "Type a model ID",
		})
}
