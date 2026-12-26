package terminal

import "rove-native/internal/i18n"

func init() {
	i18n.Register("terminal", zh, en)
}

var zh = map[string]string{
	"terminal.tabsLabel":    "终端标签",
	"terminal.termLabel":    "终端",
	"terminal.tailLabel":    "终端输出",
	"terminal.tabEngine":    "引擎",
	"terminal.tabShell":     "终端",
	"terminal.noSession":    "选择一个会话",
	"terminal.loading":      "正在加载终端",
	"terminal.empty":        "这个会话没有打开的标签",
	"terminal.notLive":      "这个标签没有在运行的会话",
	"terminal.restored":     "已恢复的会话，只读",
	"terminal.exited":       "会话已结束（退出码 %d）",
	"terminal.exitedNoCode": "会话已结束",
	"terminal.engineExited": "引擎已退出",
	"terminal.attachFailed": "打不开这个会话：",
	"terminal.tabsFailed":   "读取终端标签失败：",
	"terminal.retry":        "重试",
	"terminal.keysHeld":     "断线时输入的内容还没发出：",
	"terminal.keysSend":     "发送",
	"terminal.keysDrop":     "丢弃",
}

var en = map[string]string{
	"terminal.tabsLabel":    "Terminal tabs",
	"terminal.termLabel":    "Terminal",
	"terminal.tailLabel":    "Terminal output",
	"terminal.tabEngine":    "engine",
	"terminal.tabShell":     "shell",
	"terminal.noSession":    "Select a session",
	"terminal.loading":      "Loading terminal",
	"terminal.empty":        "This session has no open tabs",
	"terminal.notLive":      "This tab has no running session",
	"terminal.restored":     "Restored session, read-only",
	"terminal.exited":       "Session ended (exit %d)",
	"terminal.exitedNoCode": "Session ended",
	"terminal.engineExited": "Engine exited",
	"terminal.attachFailed": "Could not open this session: ",
	"terminal.tabsFailed":   "Could not load terminal tabs: ",
	"terminal.retry":        "Retry",
	"terminal.keysHeld":     "Typed while disconnected, not sent: ",
	"terminal.keysSend":     "Send",
	"terminal.keysDrop":     "Discard",
}
