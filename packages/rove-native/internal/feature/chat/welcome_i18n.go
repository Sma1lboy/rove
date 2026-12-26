package chat

import "rove-native/internal/i18n"

func init() {
	i18n.Register("welcome", welcomeZh, welcomeEn)
}

var welcomeZh = map[string]string{
	"welcome.title":         "所有编程 agent，都在一个地方",
	"welcome.body":          "一个额度用完了，换另一个接着干；agent 之间直接对话。每个会话有独立的 worktree 和分支，互不覆盖。",
	"welcome.start":         "开始第一个会话",
	"welcome.engineFound":   "已安装 agent：{list}",
	"welcome.engineMissing": "这台电脑上还没有安装编程 agent",
	"welcome.engineFix":     "设置 agent",
	"welcome.loginFound":    "已登录：{list}",
	"welcome.loginUnknown":  "可以运行，登录状态读不到：{list}",
	"welcome.loginMissing":  "还没登录：{list}",
	"welcome.loginWaiting":  "登录一个 agent",
	"welcome.loginFix":      "登录 {name}",
	"welcome.optional":      "可选",
	"welcome.github":        "连接 GitHub",
	"welcome.phone":         "配对手机 app",
	"welcome.chat":          "连接微信或飞书",
	"welcome.e2b":           "连接 E2B",
	"welcome.gitMissing":    "✗ PATH 上没有 git——Rove 需要 git 来创建 worktree",
	"welcome.gitFix":        "用你的系统包管理器安装 git",
	"welcome.failed":        "读取本机环境失败：%s",
	"welcome.offline":       "没有连上 rove，正在重连（连上后这里会自动刷新）",
	"welcome.retry":         "重试",
}

var welcomeEn = map[string]string{
	"welcome.title":         "All your coding agents, in one place",
	"welcome.body":          "When one runs out of quota, switch the session to another. Agents talk to each other directly, and every session gets its own worktree and branch.",
	"welcome.start":         "Start your first session",
	"welcome.engineFound":   "Agent installed: {list}",
	"welcome.engineMissing": "No coding agent is installed on this computer",
	"welcome.engineFix":     "Set up an agent",
	"welcome.loginFound":    "Signed in: {list}",
	"welcome.loginUnknown":  "Ready to run, sign-in not checked: {list}",
	"welcome.loginMissing":  "Not signed in: {list}",
	"welcome.loginWaiting":  "Sign in to an agent",
	"welcome.loginFix":      "Sign in to {name}",
	"welcome.optional":      "Optional",
	"welcome.github":        "Connect GitHub",
	"welcome.phone":         "Pair with phone app",
	"welcome.chat":          "Connect WeChat or Lark",
	"welcome.e2b":           "Connect E2B",
	"welcome.gitMissing":    "✗ git not found on PATH — Rove needs git to create worktrees",
	"welcome.gitFix":        "install git with your OS package manager",
	"welcome.failed":        "Couldn't read this machine's environment: %s",
	"welcome.offline":       "Not connected to rove, reconnecting (this refreshes when it does)",
	"welcome.retry":         "Retry",
}
