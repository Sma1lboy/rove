package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.dev", zhDev, enDev)
}

var zhDev = map[string]string{
	"settings.dev.experimental":   "实验性",
	"settings.dev.doctorHint":     "Daemon 卡住了？在这里重启或运行 `rove daemon restart`，会话不会中断。",
	"settings.dev.remote":         "远程工作区",
	"settings.dev.dispatcher":     "现场笔记调度器",
	"settings.dev.restart":        "重启后端",
	"settings.dev.restartAction":  "重启",
	"settings.dev.reset":          "重置 UI 状态",
	"settings.dev.resetAction":    "重置",
	"settings.dev.remoteHint":     "还没做完，启用 `rove add --remote`。",
	"settings.dev.dispatcherHint": "用 `rove api note` 记的笔记会发给这个仓库之后的每个会话。",
	"settings.dev.restartHint":    "停止 Rove 守护进程并启动新的进程，本页会自动重连。运行中的引擎会话在 PTY 宿主里，不受影响。",
	"settings.dev.restartTitle":   "重启后端？",
	"settings.dev.restartBody":    "停止 Rove 守护进程并启动新的进程，载入守护进程的改动。本页几秒后自动重连，运行中的引擎会话不受影响。",
	"settings.dev.restartDone":    "Rove：正在重启后端……",
	"settings.dev.resetHint":      "清空这台 Mac 上保存的设置和会话列表，重启 Rove 守护进程，然后刷新本页。磁盘上的 worktree 和引擎历史记录不受影响。",
	"settings.dev.resetTitle":     "重置界面状态？",
	"settings.dev.resetBody":      "清空 ~/.config/rove/state.json 和 ~/.rove/tasks.json 并重启守护进程，然后刷新本页，会话列表为空。磁盘上的 worktree 和引擎历史记录不会被动。",
	"settings.dev.resetDone":      "已重置，正在重启…",
}

var enDev = map[string]string{
	"settings.dev.experimental":   "Experimental",
	"settings.dev.doctorHint":     "Daemon stuck? Restart it here or run `rove daemon restart`; sessions stay alive.",
	"settings.dev.remote":         "Remote workspaces",
	"settings.dev.dispatcher":     "Field-notes dispatcher",
	"settings.dev.restart":        "Restart backend",
	"settings.dev.restartAction":  "Restart",
	"settings.dev.reset":          "Reset UI state",
	"settings.dev.resetAction":    "Reset",
	"settings.dev.remoteHint":     "Unfinished; enables `rove add --remote`.",
	"settings.dev.dispatcherHint": "Notes saved with `rove api note` go to every later session in that repo.",
	"settings.dev.restartHint":    "Stops the Rove daemon and starts a fresh one; this page reconnects on its own. Running engine sessions live in the PTY host and survive it.",
	"settings.dev.restartTitle":   "Restart backend?",
	"settings.dev.restartBody":    "Stops the Rove daemon and starts a fresh one, picking up daemon edits. This page reconnects in a few seconds. Running engine sessions survive.",
	"settings.dev.restartDone":    "Rove: restarting the backend…",
	"settings.dev.resetHint":      "Clears this Mac's saved settings and session list, restarts the Rove daemon, then reloads this page. Worktrees on disk and engine history are not touched.",
	"settings.dev.resetTitle":     "Reset UI state?",
	"settings.dev.resetBody":      "Wipes ~/.config/rove/state.json and ~/.rove/tasks.json and restarts the daemon, then reloads this page with an empty session list. Worktrees on disk and engine history are NOT touched.",
	"settings.dev.resetDone":      "Reset; restarting…",
}
