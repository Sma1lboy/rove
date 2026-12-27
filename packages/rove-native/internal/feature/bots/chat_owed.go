package bots

import (
	"regexp"
	"slices"
	"strings"
)

var (
	chatCode    = regexp.MustCompile("(?s)```.*?(?:```|$)|`[^`\n]*`")
	chatURL     = regexp.MustCompile(`(?i)\b(?:https?://|www\.)\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+`)
	chatQuoted  = regexp.MustCompile(`(?m)^\s*>.*$|[「『“"][^」』”"\n]*[」』”"]`)
	chatSplit   = regexp.MustCompile(`[。！？!?\n]+|\.(?:\s|$)`)
	chatClosing = regexp.MustCompile(`^(?:谢谢|感谢|多谢|辛苦|再见|拜拜|晚安|先这样|就这样|那就这样|就这么办|那就这么办|这么办吧?|thanks|thank you|thx|cheers|bye|good ?night|see you|that'?s all)|(?:辛苦了|再见|拜拜|晚安)$`)
	chatAll     = chatAllPatterns()
	chatCallAsk = regexp.MustCompile(`(?i)^(?:everyone|everybody|y'?all|folks|guys)\b[^?？.。!！\n]*[?？]`)
	chatAck     = regexp.MustCompile(`(?i)^(?:好的?|嗯+|行|收到|了解|知道了|明白了?|ok(?:ay)?|k|got it|noted|thanks?|thank you|thx|👍|🙏|👌)[\s.!。！~～]*$`)
	chatSkip    = regexp.MustCompile(`(?i)不用回(?:复|应|答|我|了|$|[\s，,。.!！~～])|无需回复|不必回复|别回复|no need to (?:reply|answer|respond)|don'?t (?:reply|answer)`)
	chatAsking  = regexp.MustCompile(`(?:[?？]|吗|呢|么)[\s。.]*$`)
	chatAtSigns = regexp.MustCompile(`[@＠]`)
	chatWord    = regexp.MustCompile(`[A-Za-z0-9_-]`)
	chatCallCue = regexp.MustCompile(`(?i)^\s*(?:[，,:：]|$|(?:你|您|帮|请|麻烦|来|能|可以|怎么|觉得|俩)|(?:can|could|please|what|how|why|do you|would|will|are you|any)(?:[^a-z]|$))`)
	chatAnd     = regexp.MustCompile(`(?i)^\s*(?:[、,，&]|和|跟|与|and\b)\s*`)
	chatParts   = regexp.MustCompile(`[，,。.!！~～\s]+`)
)

var chatEveryoneWords = []string{"everyone", "all", "所有人", "大家", "全体成员", "全体", "全员"}

func chatAllPatterns() []*regexp.Regexp {
	const greet = `(?:(?:hi|hello|hey|yo|morning|good (?:morning|afternoon|evening))\b|嗨|哈喽|早上好|晚上好|下午好|早)`
	list := []string{
		`^(?:` + greet + `[，,、\s]*)?(?:大家|各位|诸位|你们|全体成员|全体)[，,、\s]*(?:好|早|早上好|晚上好|下午好|在吗|在不在|怎么看|觉得|认为|看看|说说|聊聊|有什么|能|可以|帮|一起|都来|呢|$)`,
		`^(?:麻烦|请|拜托|劳烦)?(?:大家|各位|诸位|你们|每个人|每位|每人|所有人|全员)(?:都|各自|分别|每人|一起)?(?:来|再)?(?:说|讲|聊|回答|答|报|介绍|看|想|给|发|列|写)`,
		`^(?:大家|各位|诸位|你们|全体成员|全体)\s*[，,：:、]`,
		`^(?:all|everyone|everybody|folks|team|y'?all|guys)\s*[,:，]`,
		`(?i)^(?:all|everyone|everybody|folks|team|y'?all|guys)\s*[?？!！.]*$`,
		`(?:^|[，,、\s])(?:大家|各位|你们)(?:觉得|怎么看|认为)?(?:呢|吗)?$`,
		`(?:大家|各位|你们)(?:觉得|怎么看|认为|意下)(?:呢|吗|如何|怎么样)?$`,
		`^` + greet + `\s*,?\s*(?:everyone|everybody|all|y'?all|folks|team|guys|people)\b`,
		`\b(?:what do|do|does|did|can|could|would|how do|anyone of) (?:you all|y'?all|all of you|everyone|everybody)\b`,
		`^(?:(?:こんにちは|おはよう(?:ございます)?|こんばんは)[、,\s]*)?(?:皆さん|みなさん|皆様|みんな)(?:、|,|は|こんにちは|おはよう|どう思|$)`,
		`^(?:hola|buenos días|bonjour|salut|hallo|ciao)[,\s]+(?:a )?(?:todos|à tous|tous|tout le monde|zusammen|alle|leute|a tutti|tutti)\b`,
	}
	out := make([]*regexp.Regexp, len(list))
	for i, p := range list {
		out[i] = regexp.MustCompile(p)
	}
	return out
}

func chatPlain(text string) string {
	for _, re := range []*regexp.Regexp{chatCode, chatURL, chatQuoted} {
		text = re.ReplaceAllString(text, " ")
	}
	return text
}

func chatAddressesEveryone(text string) bool {
	if chatCallAsk.MatchString(strings.TrimSpace(chatPlain(text))) {
		return true
	}
	for _, s := range chatSplit.Split(chatPlain(text), -1) {
		s = strings.ToLower(strings.TrimSpace(s))
		if s == "" || chatClosing.MatchString(s) {
			continue
		}
		for _, re := range chatAll {
			if re.MatchString(s) {
				return true
			}
		}
	}
	return false
}

func chatWantsNoReply(text string) bool {
	plain := strings.TrimSpace(chatPlain(text))
	return chatAck.MatchString(plain) || chatSkip.MatchString(plain) && !chatAsking.MatchString(plain)
}

func chatQuietPost(text string) bool {
	if chatWantsNoReply(text) {
		return true
	}
	for _, part := range chatParts.Split(chatPlain(text), -1) {
		if part != "" && !chatAck.MatchString(part) && !chatClosing.MatchString(part) {
			return false
		}
	}
	return true
}

func chatNameAt(members []GroupMember, text string, all bool) (hit *GroupMember, size int, ok bool) {
	lower := strings.ToLower(text)
	try := func(name string, m *GroupMember) {
		n := strings.ToLower(name)
		if n == "" || !strings.HasPrefix(lower, n) {
			return
		}
		next := ""
		if len(lower) > len(n) {
			next = lower[len(n) : len(n)+1]
		}
		if next == "/" || chatWord.MatchString(name[len(name)-1:]) && chatWord.MatchString(next) {
			return
		}
		if !ok || len(n) > size {
			hit, size, ok = m, len(n), true
		}
	}
	for i := range members {
		try(members[i].Handle, &members[i])
	}
	for i := range members {
		try(members[i].Name, &members[i])
	}
	if all {
		for _, n := range chatEveryoneWords {
			try(n, nil)
		}
	}
	return
}

func chatAtNames(members []GroupMember, raw string) (named []GroupMember, all bool) {
	text := chatPlain(raw)
	for _, at := range chatAtSigns.FindAllStringIndex(text, -1) {
		if at[0] > 0 && strings.ContainsAny(text[at[0]-1:at[0]], "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_./-") {
			continue
		}
		hit, _, ok := chatNameAt(members, text[at[1]:], true)
		if !ok {
			continue
		}
		if hit == nil {
			all = true
		} else if !slices.ContainsFunc(named, func(m GroupMember) bool { return m.TaskID == hit.TaskID }) {
			named = append(named, *hit)
		}
	}
	return
}

func chatCalled(members []GroupMember, raw string) []GroupMember {
	rest := strings.TrimSpace(chatPlain(raw))
	var out []GroupMember
	for {
		hit, size, ok := chatNameAt(members, rest, false)
		if !ok || hit == nil {
			break
		}
		if !slices.ContainsFunc(out, func(m GroupMember) bool { return m.TaskID == hit.TaskID }) {
			out = append(out, *hit)
		}
		rest = rest[min(size, len(rest)):]
		more := chatAnd.FindString(rest)
		if more == "" {
			break
		}
		if _, _, ok := chatNameAt(members, rest[len(more):], false); !ok {
			break
		}
		rest = rest[len(more):]
	}
	if len(out) > 0 && chatCallCue.MatchString(rest) {
		return out
	}
	return nil
}

func chatOwed(members []GroupMember, turn GroupTurn) []GroupMember {
	if _, all := chatAtNames(nil, turn.Text); all {
		return members
	}
	if !chatWantsNoReply(turn.Text) && chatAddressesEveryone(turn.Text) {
		return members
	}
	if named, _ := chatAtNames(members, turn.Text); len(named) > 0 {
		return named
	}
	if chatQuietPost(turn.Text) {
		return nil
	}
	if called := chatCalled(members, turn.Text); len(called) > 0 {
		return called
	}
	if turn.Quote != nil && turn.Quote.Member != nil {
		for _, m := range members {
			if m.TaskID == turn.Quote.Member.TaskID {
				return []GroupMember{m}
			}
		}
	}
	return nil
}
