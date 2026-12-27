package pairing

import "rove-native/internal/i18n"

func init() {
	i18n.Register("pairing", map[string]string{
		"pairing.title":     "允许 {device} 连接这台电脑？",
		"pairing.lead":      "它将能打开 {computer} 上的会话、文件和终端。只有这次配对是你自己发起的，才允许。",
		"pairing.match":     "对方设备上也显示这组数字",
		"pairing.device":    "设备",
		"pairing.network":   "网络",
		"pairing.requested": "请求时间",
		"pairing.relay":     "经中继连接，地址未知",
		"pairing.allow":     "允许",
		"pairing.deny":      "不允许",
		"pairing.failed":    "操作没成功：{error}",
		"pairing.more":      "还有 {count} 台在等",
	}, map[string]string{
		"pairing.title":     "Allow {device} to connect?",
		"pairing.lead":      "It will be able to open your sessions, files and terminals on {computer}. Allow it only if you started this yourself.",
		"pairing.match":     "The device shows this code too",
		"pairing.device":    "Device",
		"pairing.network":   "Network",
		"pairing.requested": "Asked at",
		"pairing.relay":     "Through the relay, address unknown",
		"pairing.allow":     "Allow",
		"pairing.deny":      "Don't allow",
		"pairing.failed":    "Couldn't answer: {error}",
		"pairing.more":      "{count} more waiting",
	})
}
