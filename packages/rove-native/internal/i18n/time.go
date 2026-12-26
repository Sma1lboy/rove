package i18n

import (
	"fmt"
	"time"
)

func init() {
	Register("time", timeZh, timeEn)
}

var timeZh = map[string]string{
	"time.secondsAgo": "%d 秒前",
	"time.minutesAgo": "%d 分钟前",
	"time.hoursAgo":   "%d 小时前",
	"time.daysAgo":    "%d 天前",
}

var timeEn = map[string]string{
	"time.secondsAgo": "%ds ago",
	"time.minutesAgo": "%dm ago",
	"time.hoursAgo":   "%dh ago",
	"time.daysAgo":    "%dd ago",
}

func Ago(ms int64) string {
	return AgoAt(ms, time.Now().UnixMilli())
}

func AgoAt(ms, now int64) string {
	if ms <= 0 {
		return ""
	}
	delta := now - ms
	if delta < 0 {
		delta = 0
	}
	minutes := delta / 60000
	hours := minutes / 60
	days := hours / 24
	switch {
	case minutes < 1:
		return fmt.Sprintf(Peek("time.secondsAgo"), delta/1000)
	case hours < 1:
		return fmt.Sprintf(Peek("time.minutesAgo"), minutes)
	case days < 1:
		return fmt.Sprintf(Peek("time.hoursAgo"), hours)
	default:
		return fmt.Sprintf(Peek("time.daysAgo"), days)
	}
}
