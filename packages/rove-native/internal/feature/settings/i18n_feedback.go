package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.feedback", zhFeedback, enFeedback)
}

var zhFeedback = map[string]string{
	"settings.feedback.hint":         "在 Rove 仓库提一个公开的 GitHub issue。",
	"settings.feedback.kind":         "类型",
	"settings.feedback.bug":          "缺陷",
	"settings.feedback.idea":         "想法",
	"settings.feedback.question":     "问题",
	"settings.feedback.prompt":       "哪里不对，或者你想让 Rove 做什么？",
	"settings.feedback.placeholder":  "描述你遇到的情况或想要的功能…",
	"settings.feedback.fileAsIs":     "直接提交",
	"settings.feedback.note":         "agent 会补上版本和日志，把草稿给你看，你说可以才提交。「直接提交」会马上提交，第一行当标题。",
	"settings.feedback.draft":        "起草 issue",
	"settings.feedback.reportFailed": "没能开始对话。",
	"settings.feedback.reportPrompt": "你在帮用户把 Rove 本身的问题（不是他们自己项目的问题）提成一个 GitHub issue。先问清楚他们当时在做什么、哪里不对劲：一到三个简短的问题，一次问一个。然后收集上下文：运行 `rove --version` 和 `rove daemon status`，只有问题可能和 daemon 有关时才读 `${ROVE_HOME_DIR:-$HOME}/.rove/daemon.log` 的最后约 50 行。起草 issue 的标题和正文（发生了什么、期望什么、复现步骤、相关输出）并展示给用户。用户确认之后才提交，用 heredoc：`rove feedback --kind bug|idea|question --title \"...\" --body-file - <<'EOF'`，接正文，最后一行 `EOF`。然后把 issue 链接发给用户。如果输出的是预填链接（没装 gh 或没登录），把链接给用户，并告诉他运行 `gh auth login`。",
	"settings.feedback.reportGiven":  "用户已经写了下面这段，标记为 {kind}。从这段开始，只问它没说清的部分：\n\n{text}",
	"settings.feedback.sent":         "已提交 issue #{number}",
	"settings.feedback.notFiled":     "还没提交。{hint}",
	"settings.feedback.openLink":     "打开预填的 issue",
	"settings.feedback.sending":      "提交中…",
	"settings.feedback.empty":        "请先写点内容。",
	"settings.feedback.draftNote":    "让 agent 起草 issue 需要 Scratch 会话，原生客户端暂不支持。",
}

var enFeedback = map[string]string{
	"settings.feedback.hint":         "Files a public GitHub issue on the Rove repo.",
	"settings.feedback.kind":         "Kind",
	"settings.feedback.bug":          "Bug",
	"settings.feedback.idea":         "Idea",
	"settings.feedback.question":     "Question",
	"settings.feedback.prompt":       "What went wrong, or what would you like Rove to do?",
	"settings.feedback.placeholder":  "Describe what happened or what you want…",
	"settings.feedback.fileAsIs":     "File as-is",
	"settings.feedback.note":         "An agent adds your version and logs, shows you the draft and files it once you say OK. File as-is posts it now, titled by its first line.",
	"settings.feedback.draft":        "Draft the issue",
	"settings.feedback.reportFailed": "Could not start the conversation.",
	"settings.feedback.reportPrompt": "You are helping the user report a problem with Rove itself (not their own project) as a GitHub issue. First ask what they were doing and what felt wrong: one to three short questions, one at a time. Then collect context: run `rove --version` and `rove daemon status`, and read the last ~50 lines of `${ROVE_HOME_DIR:-$HOME}/.rove/daemon.log` only if the problem could involve the daemon. Draft an issue title and body (what happened, what they expected, steps, relevant output) and show it to the user. Only after they say OK, file it with a heredoc: `rove feedback --kind bug|idea|question --title \"...\" --body-file - <<'EOF'` followed by the body and `EOF`. Then share the issue URL. If it prints a prefilled link instead (gh missing or signed out), give the link to the user and tell them to run `gh auth login`.",
	"settings.feedback.reportGiven":  "The user already wrote this, marked as {kind}. Start from it and ask only what it leaves out:\n\n{text}",
	"settings.feedback.sent":         "Filed issue #{number}",
	"settings.feedback.notFiled":     "Not filed yet. {hint}",
	"settings.feedback.openLink":     "Open the prefilled issue",
	"settings.feedback.sending":      "Filing…",
	"settings.feedback.empty":        "Write something first.",
	"settings.feedback.draftNote":    "Drafting with an agent needs a Scratch session; not available in the native client yet.",
}
