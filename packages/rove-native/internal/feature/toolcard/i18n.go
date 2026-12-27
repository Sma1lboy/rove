package toolcard

import "rove-native/internal/i18n"

func init() {
	i18n.Register("toolcard", zh, en)
}

var zh = map[string]string{
	"toolcard.failed":           "失败",
	"toolcard.denied":           "已拒绝",
	"toolcard.question":         "提问",
	"toolcard.roveGate":         "你的回答",
	"toolcard.noChoice":         "未回答",
	"toolcard.saidBelow":        "你用自己的话答了，见下一条",
	"toolcard.saidRest":         "其余用自己的话答了，见下一条",
	"toolcard.saidAnswer":       "用自己的话答的，见下一条消息",
	"toolcard.awaitingAnswer":   "等你回答",
	"toolcard.heldQuestion":     "先留着，之后再答",
	"toolcard.skipped":          "已跳过",
	"toolcard.noAnswer":         "没有记录到回答",
	"toolcard.askFailed":        "没等到回答就中断了",
	"toolcard.heldApproval":     "没有运行，留给你决定",
	"toolcard.awaitingApproval": "还没运行，等你批准",
}

var en = map[string]string{
	"toolcard.failed":           "failed",
	"toolcard.denied":           "denied",
	"toolcard.question":         "Question",
	"toolcard.roveGate":         "Your answer",
	"toolcard.noChoice":         "not answered",
	"toolcard.saidBelow":        "answered in your own words, below",
	"toolcard.saidRest":         "the rest in your own words, below",
	"toolcard.saidAnswer":       "in your own words, in the message below",
	"toolcard.awaitingAnswer":   "waiting for your answer",
	"toolcard.heldQuestion":     "kept open for later",
	"toolcard.skipped":          "skipped",
	"toolcard.noAnswer":         "no answer recorded",
	"toolcard.askFailed":        "ended without an answer",
	"toolcard.heldApproval":     "not run, held for your decision",
	"toolcard.awaitingApproval": "not run yet, waiting for your approval",
}
