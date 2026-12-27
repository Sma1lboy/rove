package bots

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type chatMsg struct {
	Ref   string
	Seq   int
	Who   *GroupMember
	State string
	Text  string
	At    float64
	Quote *GroupQuote
	Files []GroupFile
	Board []string
	Offer *GroupOffer
	Live  bool
	Fault string
	Ask   *HeadlessAsk
}

const chatRunAsk = 10_000

func chatTyping(turn *GroupTurn, runs []GroupRun) []GroupMember {
	seen := map[string]bool{}
	var out []GroupMember
	add := func(m GroupMember) {
		if !seen[m.TaskID] {
			seen[m.TaskID] = true
			out = append(out, m)
		}
	}
	for _, r := range runs {
		if r.Typing {
			add(r.Member)
		}
	}
	if turn == nil || !groupBusy(turn) {
		return out
	}
	for _, r := range turn.Replies {
		if r.State == "pending" && (r.Typing || r.Stage == "reply") {
			add(r.Member)
		}
	}
	return out
}

func chatWithRunAsks(turn GroupTurn, runs []GroupRun) GroupTurn {
	var rows []GroupReply
	for _, r := range runs {
		if r.Ask != nil && turn.Seq > 0 && r.Trigger == turn.Seq {
			rows = append(rows, GroupReply{ID: chatRunAsk + len(rows), Member: r.Member, State: "pending", Stage: "reply", Ask: r.Ask})
		}
	}
	if len(rows) > 0 {
		turn.Replies = append(slices.Clone(turn.Replies), rows...)
	}
	return turn
}

func chatWriting(r GroupReply) bool { return r.State == "pending" && r.Typing && r.Partial != "" }

var chatShown = map[string]bool{"done": true, "failed": true, "unavailable": true, "interrupted": true, "stopped": true}

func chatUncalledFailures(turn GroupTurn) func(GroupReply) bool {
	if !slices.ContainsFunc(turn.Replies, func(r GroupReply) bool { return r.State == "failed" }) {
		return func(GroupReply) bool { return false }
	}
	var members []GroupMember
	seen := map[string]bool{}
	for _, r := range turn.Replies {
		if !seen[r.Member.TaskID] {
			seen[r.Member.TaskID] = true
			members = append(members, r.Member)
		}
	}
	owed := map[string]bool{}
	for _, m := range chatOwed(members, turn) {
		owed[m.TaskID] = true
	}
	return func(r GroupReply) bool { return r.State == "failed" && (r.Stage == "judge" || !owed[r.Member.TaskID]) }
}

type chatJudge struct {
	Fault   string
	Members []GroupMember
}

func chatJudgeFailures(turn GroupTurn) []chatJudge {
	if groupBusy(&turn) || slices.ContainsFunc(turn.Replies, func(r GroupReply) bool { return r.State == "done" || r.State == "silent" }) {
		return nil
	}
	var out []chatJudge
	seen := map[string]bool{}
	for _, r := range turn.Replies {
		if r.State != "failed" || r.Stage != "judge" || seen[r.Member.TaskID] {
			continue
		}
		seen[r.Member.TaskID] = true
		fault := r.Fault
		if fault == "" {
			fault = "engine"
		}
		i := slices.IndexFunc(out, func(j chatJudge) bool { return j.Fault == fault })
		if i < 0 {
			out = append(out, chatJudge{Fault: fault})
			i = len(out) - 1
		}
		out[i].Members = append(out[i].Members, r.Member)
	}
	return out
}

func chatTurnMessages(turn GroupTurn) []chatMsg {
	base := strconv.Itoa(turn.Seq)
	if turn.Author != nil {
		state := turn.Status
		if state == "" {
			state = "done"
		}
		return []chatMsg{{Ref: base, Seq: turn.Seq, Who: turn.Author, State: state, Text: turn.Text, At: turn.At, Quote: turn.Quote, Fault: turn.Fault, Files: turn.Files}}
	}
	out := []chatMsg{{Ref: base, Seq: turn.Seq, State: "said", Text: turn.Text, At: turn.At, Quote: turn.Quote, Files: turn.Files}}
	hidden := chatUncalledFailures(turn)
	for i, row := range turn.Replies {
		shown := chatShown[row.State] || chatWriting(row) || row.State == "pending" && row.Ask != nil
		if !shown || hidden(row) {
			continue
		}
		n := row.ID
		if n == 0 {
			n = i + 1
		}
		member := row.Member
		text := row.Text
		if text == "" {
			text = row.Partial
		}
		msg := chatMsg{
			Ref: fmt.Sprintf("%d.%d", turn.Seq, n), Seq: turn.Seq, Who: &member, State: row.State, Text: text,
			At: row.At, Board: row.Board, Offer: row.Offer, Fault: row.Fault,
			Live: chatWriting(row) || row.State == "pending" && row.Ask != nil,
		}
		if row.State == "pending" {
			msg.Ask = row.Ask
		}
		out = append(out, msg)
	}
	return out
}

func chatAuthor(m chatMsg) string {
	if m.Who == nil {
		return "owner"
	}
	return m.Who.TaskID
}

func chatSameDay(a, b float64) bool {
	ay, am, ad := time.UnixMilli(int64(a)).Date()
	by, bm, bd := time.UnixMilli(int64(b)).Date()
	return ay == by && am == bm && ad == bd
}

func chatJoins(prev *chatMsg, m chatMsg) bool {
	if prev == nil || chatAuthor(*prev) != chatAuthor(m) || m.Quote != nil || m.State != prev.State {
		return false
	}
	if prev.At > 0 && m.At > 0 {
		return m.At-prev.At < 5*60_000 && chatSameDay(prev.At, m.At)
	}
	return prev.At == 0 && m.At == 0
}

var chatZHWeekdays = [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}

func chatDayLine(at float64, locale string) string {
	t := time.UnixMilli(int64(at))
	midnight := func(t time.Time) time.Time {
		y, m, d := t.Date()
		return time.Date(y, m, d, 0, 0, 0, 0, t.Location())
	}
	days := int((midnight(time.Now()).Sub(midnight(t)).Hours() + 12) / 24)
	zh := locale != "en"
	if days <= 1 {
		switch {
		case days == 1 && zh:
			return "昨天"
		case days == 0 && zh:
			return "今天"
		case days == -1 && zh:
			return "明天"
		case days == 1:
			return "Yesterday"
		case days == 0:
			return "Today"
		case days == -1:
			return "Tomorrow"
		}
	}
	if zh {
		return fmt.Sprintf("%d月%d日%s", int(t.Month()), t.Day(), chatZHWeekdays[t.Weekday()])
	}
	return t.Format("Mon, Jan 2")
}

func chatClock(at float64) string { return time.UnixMilli(int64(at)).Format("15:04") }

func chatMemberLabel(m GroupMember) string {
	if m.Name == m.Handle {
		return m.Name
	}
	return m.Name + " (@" + m.Handle + ")"
}

func chatExcerpt(text string) string {
	flat := strings.Join(strings.FieldsFunc(text, unicode.IsSpace), " ")
	return truncateRunes(flat, 200)
}

func chatFill(s string, kv ...string) string {
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}
