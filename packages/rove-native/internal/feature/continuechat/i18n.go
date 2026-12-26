package continuechat

import "rove-native/internal/i18n"

func init() {
	i18n.Register("continuechat", zh, en)
}

var zh = map[string]string{
	"continuechat.forkTitle":        "继续聊天",
	"continuechat.forkSource":       "从「%s」继续",
	"continuechat.forkHint":         "会从这个会话的分支继续，新会话有新的 worktree。",
	"continuechat.forkPrompt":       "想接着说什么？",
	"continuechat.forkBase":         "分支",
	"continuechat.forkAttempts":     "次数",
	"continuechat.forkSend":         "继续",
	"continuechat.forkNeeds":        "先写下要接着说的内容。",
	"continuechat.runAgainTitle":    "再跑一次",
	"continuechat.runAgainSource":   "用「%s」的提示词再跑一次",
	"continuechat.runAgainHint":     "在原来的文件夹用同一段提示词重开一个会话。",
	"continuechat.runAgainPrompt":   "提示词",
	"continuechat.runAgainSend":     "再跑一次",
	"continuechat.runAgainNoPrompt": "这个会话没有保存提示词。",
	"continuechat.runAgainLoading":  "正在读取原提示词…",
	"continuechat.cancel":           "取消",
	"continuechat.close":            "关闭",
	"continuechat.sending":          "正在创建…",
	"continuechat.failed":           "创建失败：%s",
	"continuechat.forkLeftBehind":   "已创建，但没能从原分支接上：%s",
	"continuechat.engine":           "引擎",
}

var en = map[string]string{
	"continuechat.forkTitle":        "Continue chat",
	"continuechat.forkSource":       "Continue from \"%s\"",
	"continuechat.forkHint":         "Starts a new worktree from this conversation's branch.",
	"continuechat.forkPrompt":       "What would you like to say next?",
	"continuechat.forkBase":         "Branch",
	"continuechat.forkAttempts":     "Attempts",
	"continuechat.forkSend":         "Continue",
	"continuechat.forkNeeds":        "Write what you want to continue with first.",
	"continuechat.runAgainTitle":    "Run again",
	"continuechat.runAgainSource":   "Run \"%s\"'s prompt again",
	"continuechat.runAgainHint":     "Starts a new session in the original folder with the same prompt.",
	"continuechat.runAgainPrompt":   "Prompt",
	"continuechat.runAgainSend":     "Run again",
	"continuechat.runAgainNoPrompt": "This session has no saved prompt.",
	"continuechat.runAgainLoading":  "Loading the original prompt…",
	"continuechat.cancel":           "Cancel",
	"continuechat.close":            "Close",
	"continuechat.sending":          "Creating…",
	"continuechat.failed":           "Could not create: %s",
	"continuechat.forkLeftBehind":   "Created, but could not continue from the branch: %s",
	"continuechat.engine":           "Engine",
}
