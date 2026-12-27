package gateask

import "rove-native/internal/i18n"

func init() {
	i18n.Register("gate",
		map[string]string{
			"gate.skip":       "跳过",
			"gate.answered":   "已回答：%s",
			"gate.selected":   "已选",
			"gate.faceEdit":   "修改外观",
			"gate.notArrived": "这条没有送到 agent",
			"gate.unsure":     "这条可能没送到 agent",
			"gate.mayRepeat":  "对方可能已经收到",
			"gate.resend":     "重发",
		},
		map[string]string{
			"gate.skip":       "Skip",
			"gate.answered":   "Answered: %s",
			"gate.selected":   "Selected",
			"gate.faceEdit":   "Change look",
			"gate.notArrived": "This did not reach the agent",
			"gate.unsure":     "This may not have reached the agent",
			"gate.mayRepeat":  "The other side may already have it",
			"gate.resend":     "Send again",
		},
	)
}
