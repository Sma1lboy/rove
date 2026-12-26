package toolcard

import "rove-native/internal/i18n"

func init() {
	i18n.Register("toolcard", zh, en)
}

var zh = map[string]string{
	"toolcard.running":       "运行中…",
	"toolcard.failed":        "失败",
	"toolcard.declined":      "已拒绝",
	"toolcard.waiting":       "等你回答",
	"toolcard.noAnswer":      "未回答",
	"toolcard.skipped":       "已跳过",
	"toolcard.keptOpen":      "先留着，之后再答",
	"toolcard.said":          "你用自己的话答了，见下一条",
	"toolcard.saidRest":      "其余用自己的话答了，见下一条",
	"toolcard.askFailed":     "没等到回答就中断了",
	"toolcard.name.todo":     "待办",
	"toolcard.name.agent":    "子 agent",
	"toolcard.name.ask":      "提问",
	"toolcard.name.answer":   "你的回答",
	"toolcard.editN":         "第 %d/%d 处改动",
	"toolcard.more":          "%s 等 %d 项",
	"toolcard.cutLines":      "删除第 %s 行",
	"toolcard.outputLabel":   "输出",
	"toolcard.moreLines":     "… 还有 %d 行",
	"toolcard.showAllLines":  "展开全部 %d 行",
	"toolcard.collapseLines": "收起",
	"toolcard.inputLabel":    "输入",
	"toolcard.commandLabel":  "命令",
	"toolcard.diffLabel":     "改动",
}

var en = map[string]string{
	"toolcard.running":       "Running…",
	"toolcard.failed":        "failed",
	"toolcard.declined":      "denied",
	"toolcard.waiting":       "waiting for your answer",
	"toolcard.noAnswer":      "not answered",
	"toolcard.skipped":       "skipped",
	"toolcard.keptOpen":      "kept open for later",
	"toolcard.said":          "answered in your own words, below",
	"toolcard.saidRest":      "the rest in your own words, below",
	"toolcard.askFailed":     "ended without an answer",
	"toolcard.name.todo":     "Todo",
	"toolcard.name.agent":    "Subagent",
	"toolcard.name.ask":      "Question",
	"toolcard.name.answer":   "Your answer",
	"toolcard.editN":         "Edit %d of %d",
	"toolcard.more":          "%s +%d",
	"toolcard.cutLines":      "Delete lines %s",
	"toolcard.outputLabel":   "Output",
	"toolcard.moreLines":     "… +%d lines",
	"toolcard.showAllLines":  "Show all %d lines",
	"toolcard.collapseLines": "Collapse",
	"toolcard.inputLabel":    "Input",
	"toolcard.commandLabel":  "Command",
	"toolcard.diffLabel":     "Changes",
}
