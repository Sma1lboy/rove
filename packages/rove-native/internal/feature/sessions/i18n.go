package sessions

import "rove-native/internal/i18n"

func init() {
	i18n.Register("sessions", zh, en)
}

var zh = map[string]string{
	"sessions.empty":         "还没有会话",
	"sessions.listLabel":     "会话",
	"sessions.ungrouped":     "未分组",
	"sessions.selectOne":     "选择一个会话",
	"sessions.selectHint":    "从左侧选择一个会话开始聊天",
	"sessions.panelTitle":    "会话信息",
	"sessions.panelEmpty":    "未选择会话",
	"sessions.panelBranch":   "分支",
	"sessions.panelRepo":     "项目",
	"sessions.panelStatus":   "状态",
	"sessions.panelID":       "会话 ID",
	"sessions.cmdPrev":       "上一个会话",
	"sessions.cmdNext":       "下一个会话",
	"sessions.cmdShowPanel":  "会话信息侧栏",
	"sessions.statusWorking": "运行中",
	"sessions.statusWaiting": "等待你",
	"sessions.statusError":   "出错",
	"sessions.statusDone":    "完成",
	"sessions.statusIdle":    "空闲",
	"sessions.statusPaused":  "已暂停",
}

var en = map[string]string{
	"sessions.empty":         "No sessions yet",
	"sessions.listLabel":     "Sessions",
	"sessions.ungrouped":     "Ungrouped",
	"sessions.selectOne":     "Select a session",
	"sessions.selectHint":    "Pick a session on the left to start chatting",
	"sessions.panelTitle":    "Session info",
	"sessions.panelEmpty":    "No session selected",
	"sessions.panelBranch":   "Branch",
	"sessions.panelRepo":     "Project",
	"sessions.panelStatus":   "Status",
	"sessions.panelID":       "Session ID",
	"sessions.cmdPrev":       "Previous session",
	"sessions.cmdNext":       "Next session",
	"sessions.cmdShowPanel":  "Session info panel",
	"sessions.statusWorking": "Working",
	"sessions.statusWaiting": "Waiting",
	"sessions.statusError":   "Error",
	"sessions.statusDone":    "Done",
	"sessions.statusIdle":    "Idle",
	"sessions.statusPaused":  "Paused",
}
