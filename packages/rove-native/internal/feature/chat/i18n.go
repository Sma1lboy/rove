package chat

import "rove-native/internal/i18n"

func init() {
	i18n.Register("chat", zh, en)
}

var zh = map[string]string{
	"chat.pageTitle":         "聊天",
	"chat.noTranscript":      "还没有对话内容。",
	"chat.terminalNoHistory": "这个引擎没有 Rove 能读取的历史记录，显示的是它的终端末尾。",
	"chat.subscribeFailed":   "实时更新已断开：",
	"chat.subscribeRetrying": "实时更新中断，正在重试：",
	"chat.loadFailed":        "这段对话打不开：",
	"chat.loadOlderFailed":   "加载更早的消息失败：",
	"chat.retry":             "重试",
	"chat.loadOlder":         "加载更早",
	"chat.loadingOlder":      "加载中…",
	"chat.placeholder":       "给会话发消息…",
	"chat.send":              "发送",
	"chat.sending":           "发送中…",
	"chat.sendFailed":        "发送失败：",
	"chat.offline":           "连接恢复后可发送",
	"chat.enterHint":         "Enter 发送",
	"chat.systemLabel":       "系统",
	"chat.tool":              "工具",
	"chat.failed":            "失败",
	"chat.pending":           "发送中",
}

var en = map[string]string{
	"chat.pageTitle":         "Chat",
	"chat.noTranscript":      "Nothing said yet.",
	"chat.terminalNoHistory": "This engine keeps no history Rove can read. Showing its terminal tail.",
	"chat.subscribeFailed":   "Live updates stopped: ",
	"chat.subscribeRetrying": "Live updates interrupted, retrying: ",
	"chat.loadFailed":        "This conversation cannot be opened: ",
	"chat.loadOlderFailed":   "Could not load earlier messages: ",
	"chat.retry":             "Retry",
	"chat.loadOlder":         "Load earlier",
	"chat.loadingOlder":      "Loading…",
	"chat.placeholder":       "Message the session…",
	"chat.send":              "Send",
	"chat.sending":           "Sending…",
	"chat.sendFailed":        "Couldn't send: ",
	"chat.offline":           "Reconnect to send",
	"chat.enterHint":         "Enter to send",
	"chat.systemLabel":       "System",
	"chat.tool":              "tool",
	"chat.failed":            "failed",
	"chat.pending":           "Sending",
}
