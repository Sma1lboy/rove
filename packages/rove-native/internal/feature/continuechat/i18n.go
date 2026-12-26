package continuechat

import "rove-native/internal/i18n"

func init() {
	i18n.Register("continuechat", zh, en)
}

var zh = map[string]string{
	"continuechat.forkTitle":        "在新 worktree 中分叉",
	"continuechat.forkHint":         "从选定的基准分支开始，在独立分支中工作。",
	"continuechat.forkPrompt":       "描述一个任务，或提个问题",
	"continuechat.forkBase":         "基于分支",
	"continuechat.forkAttempts":     "尝试次数",
	"continuechat.forkSend":         "创建分支会话",
	"continuechat.forkNeeds":        "fork 会话需要填写消息",
	"continuechat.forkLeftBehind":   "已从最近一次提交开始——未提交的改动留在原会话里（%s）",
	"continuechat.ownFolder":        "独立 worktree",
	"continuechat.fromSession":      "来自 %s",
	"continuechat.runAgainTitle":    "重新运行",
	"continuechat.runAgainHint":     "在新会话里重新执行这段指令，新会话有自己的分支和 worktree。",
	"continuechat.runAgainSend":     "重新运行",
	"continuechat.runAgainNoPrompt": "这个会话没有保存的提示词",
	"continuechat.runAgainLoading":  "加载中…",
	"continuechat.uncertain":        "无法确认启动结果。请先查看会话列表，避免重复创建。",
	"continuechat.cancel":           "取消",
	"continuechat.close":            "关闭",
	"continuechat.engine":           "引擎",
}

var en = map[string]string{
	"continuechat.forkTitle":        "Fork into a new worktree",
	"continuechat.forkHint":         "Start a separate branch from the selected base.",
	"continuechat.forkPrompt":       "Describe a task or ask a question",
	"continuechat.forkBase":         "Fork from branch",
	"continuechat.forkAttempts":     "Attempts",
	"continuechat.forkSend":         "Create fork",
	"continuechat.forkNeeds":        "A message is required to fork a session",
	"continuechat.forkLeftBehind":   "Started from the last commit — uncommitted work stays in the original session (%s)",
	"continuechat.ownFolder":        "New worktree",
	"continuechat.fromSession":      "From %s",
	"continuechat.runAgainTitle":    "Run again",
	"continuechat.runAgainHint":     "Runs this brief again in a new session, on its own branch and worktree.",
	"continuechat.runAgainSend":     "Run again",
	"continuechat.runAgainNoPrompt": "This session has no stored prompt",
	"continuechat.runAgainLoading":  "Loading…",
	"continuechat.uncertain":        "Start unconfirmed. Check Sessions before starting again.",
	"continuechat.cancel":           "Cancel",
	"continuechat.close":            "Close",
	"continuechat.engine":           "Engine",
}
