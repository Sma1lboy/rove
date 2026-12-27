package bots

import (
	"strings"

	"rove-native/internal/i18n"
)

func init() {
	i18n.Register("botlist", listZH, listEN)
}

func listT(key string, pairs ...string) string {
	return listFill(i18n.T("botlist."+key), pairs...)
}

func listPeek(key string, pairs ...string) string {
	return listFill(i18n.Peek("botlist."+key), pairs...)
}

func listFill(text string, pairs ...string) string {
	for i := 0; i+1 < len(pairs); i += 2 {
		text = strings.ReplaceAll(text, "{"+pairs[i]+"}", pairs[i+1])
	}
	return text
}
