package continuechat

import "rove-native/internal/i18n"

func init() {
	i18n.Register("continuechat", zh, en)
}

var zh = map[string]string{
	"continuechat.forkTitle":        "在新 worktree 中分叉",
	"continuechat.forkSource":       "从「%s」继续",
	"continuechat.forkHint":         "从选定的基准分支开始，在独立分支中工作。",
	"continuechat.forkPrompt":       "描述一个任务，或提个问题",
	"continuechat.forkBase":         "基于分支",
	"continuechat.forkAttempts":     "尝试次数",
	"continuechat.forkSend":         "创建分支会话",
	"continuechat.forkNeeds":        "fork 会话需要填写消息",
	"continuechat.runAgainTitle":    "重新运行",
	"continuechat.runAgainSource":   "来自会话「%s」的指令",
	"continuechat.runAgainHint":     "在新会话里重新执行这段指令，新会话有自己的分支和 worktree。",
	"continuechat.runAgainSend":     "重新运行",
	"continuechat.runAgainNoPrompt": "这个会话没有保存的提示词",
	"continuechat.runAgainLoading":  "正在读取原提示词…",
	"continuechat.cancel":           "取消",
	"continuechat.close":            "关闭",
	"continuechat.sending":          "正在创建…",
	"continuechat.forkLeftBehind":   "已从最近一次提交开始——未提交的改动留在原会话里（%s）",
	"continuechat.engine":           "引擎",
}

var en = map[string]string{
	"continuechat.forkTitle":        "Fork into a new worktree",
	"continuechat.forkSource":       "Continue from \"%s\"",
	"continuechat.forkHint":         "Start a separate branch from the selected base.",
	"continuechat.forkPrompt":       "Describe a task or ask a question",
	"continuechat.forkBase":         "Fork from branch",
	"continuechat.forkAttempts":     "Attempts",
	"continuechat.forkSend":         "Create fork",
	"continuechat.forkNeeds":        "A message is required to fork a session",
	"continuechat.runAgainTitle":    "Run again",
	"continuechat.runAgainSource":   "Brief from “%s”",
	"continuechat.runAgainHint":     "Runs this brief again in a new session, on its own branch and worktree.",
	"continuechat.runAgainSend":     "Run again",
	"continuechat.runAgainNoPrompt": "This session has no stored prompt",
	"continuechat.runAgainLoading":  "Loading the original prompt…",
	"continuechat.cancel":           "Cancel",
	"continuechat.close":            "Close",
	"continuechat.sending":          "Creating…",
	"continuechat.forkLeftBehind":   "Started from the last commit — uncommitted work stays in the original session (%s)",
	"continuechat.engine":           "Engine",
}
