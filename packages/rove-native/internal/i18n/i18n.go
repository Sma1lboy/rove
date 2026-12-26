package i18n

import (
	"strings"

	"github.com/egoist/mygo/ui"
)

var current = ui.NewSignal("zh")

func Normalize(locale string) string {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(locale)), "en") {
		return "en"
	}
	return "zh"
}

func Set(locale string) {
	current.Set(Normalize(locale))
}

func Current() string {
	return current.Get()
}

func T(key string) string {
	cat := catalogs[current.Get()]
	if s, ok := cat[key]; ok {
		return s
	}
	if s, ok := zh[key]; ok {
		return s
	}
	return key
}

var catalogs = map[string]map[string]string{"zh": zh, "en": en}

var zh = map[string]string{
	"app.name":            "Rove",
	"conn.connecting":     "连接中…",
	"conn.open":           "已连接",
	"conn.retrying":       "重连中…",
	"conn.signedOut":      "需要重新登录",
	"sessions.empty":      "还没有会话",
	"sessions.listLabel":  "会话",
	"sessions.ungrouped":  "未分组",
	"sessions.selectOne":  "选择一个会话",
	"sessions.selectHint": "从左侧选择一个会话开始聊天",
	"chat.noTranscript":   "这个会话没有聊天记录",
	"chat.loadFailed":     "加载会话失败",
	"chat.retry":          "重试",
	"chat.loadOlder":      "加载更早的消息",
	"chat.loadingOlder":   "加载中…",
	"chat.placeholder":    "给会话发消息…",
	"chat.send":           "发送",
	"chat.sending":        "发送中…",
	"chat.sendFailed":     "发送失败",
	"chat.offline":        "连接恢复后可发送",
	"chat.enterHint":      "Enter 发送",
	"chat.systemLabel":    "系统",
	"chat.tool":           "工具",
	"chat.pending":        "发送中",
	"status.working":      "运行中",
	"status.waiting":      "等待你",
	"status.error":        "出错",
	"status.done":         "完成",
	"status.idle":         "空闲",
	"status.paused":       "已暂停",
}

var en = map[string]string{
	"app.name":            "Rove",
	"conn.connecting":     "Connecting…",
	"conn.open":           "Connected",
	"conn.retrying":       "Reconnecting…",
	"conn.signedOut":      "Signed out",
	"sessions.empty":      "No sessions yet",
	"sessions.listLabel":  "Sessions",
	"sessions.ungrouped":  "Ungrouped",
	"sessions.selectOne":  "Select a session",
	"sessions.selectHint": "Pick a session on the left to start chatting",
	"chat.noTranscript":   "This session has no conversation",
	"chat.loadFailed":     "Could not load the conversation",
	"chat.retry":          "Retry",
	"chat.loadOlder":      "Load earlier messages",
	"chat.loadingOlder":   "Loading…",
	"chat.placeholder":    "Message the session…",
	"chat.send":           "Send",
	"chat.sending":        "Sending…",
	"chat.sendFailed":     "Send failed",
	"chat.offline":        "Reconnect to send",
	"chat.enterHint":      "Enter to send",
	"chat.systemLabel":    "System",
	"chat.tool":           "tool",
	"chat.pending":        "Sending",
	"status.working":      "Working",
	"status.waiting":      "Waiting",
	"status.error":        "Error",
	"status.done":         "Done",
	"status.idle":         "Idle",
	"status.paused":       "Paused",
}
