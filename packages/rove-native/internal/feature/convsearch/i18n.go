package convsearch

import "rove-native/internal/i18n"

func init() {
	i18n.Register("convsearch", map[string]string{
		"convsearch.inConversations": "在对话里",
		"convsearch.searching":       "搜索中…",
		"convsearch.none":            "没有说过「{query}」。",
		"convsearch.you":             "你",
		"convsearch.agent":           "agent",
		"convsearch.truncated":       "为了快提前停了；多加一个词缩小范围。",
		"convsearch.skipped":         "有 {count} 个会话没搜：Rove 读不了它的引擎记录。",
		"convsearch.notSearched":     "没有搜：{machines}。",
		"convsearch.noAnswer":        "{machine}（没有回应）",
		"convsearch.tooOld":          "{machine}（那边的 Rove 太旧）",
	}, map[string]string{
		"convsearch.inConversations": "In conversations",
		"convsearch.searching":       "Searching…",
		"convsearch.none":            "Nothing said matches “{query}”.",
		"convsearch.you":             "You",
		"convsearch.agent":           "Agent",
		"convsearch.truncated":       "Stopped early to stay fast; add a word to narrow it.",
		"convsearch.skipped":         "{count} session(s) not searched: Rove cannot read that engine's history.",
		"convsearch.notSearched":     "Not searched: {machines}.",
		"convsearch.noAnswer":        "{machine} (did not answer)",
		"convsearch.tooOld":          "{machine} (its Rove is too old)",
	})
}
