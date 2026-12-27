package bots

import (
	"slices"
	"strconv"

	"rove-native/internal/i18n"
)

const chatBoardItems = 100

type chatSent struct {
	ID    string
	Label string
	Repo  string
	Kind  string
	At    float64
}

type chatRow struct {
	Key    string
	Kind   string
	Msg    chatMsg
	Head   bool
	Quoted []string
	Thread int
	Sent   []chatSent
	Note   string
	Turn   GroupTurn
	Judge  []chatJudge
}

func chatRows(m *Model, turns []GroupTurn, threaded map[string]int, sent []chatSent) []chatRow {
	locale := i18n.Current()
	quoted := map[string][]string{}
	for _, turn := range turns {
		for _, msg := range chatTurnMessages(turn) {
			if msg.Quote != nil {
				quoted[msg.Quote.Ref] = append(quoted[msg.Quote.Ref], msg.Ref)
			}
		}
	}
	sentBy := map[string][]chatSent{}
	for _, h := range m.Board.Get().Sent {
		if h.Item == "" {
			i := slices.IndexFunc(sent, func(s chatSent) bool { return s.ID == h.ID })
			if i >= 0 {
				sentBy[h.From] = append(sentBy[h.From], sent[i])
			}
		}
	}
	var out []chatRow
	var prev *chatMsg
	lastAt := 0.0
	for _, turn := range turns {
		for _, msg := range chatTurnMessages(turn) {
			msg := msg
			if msg.At > 0 && (lastAt == 0 || !chatSameDay(lastAt, msg.At)) {
				out = append(out, chatRow{Key: "day-" + msg.Ref, Kind: "day", Note: chatDayLine(msg.At, locale)})
				prev = nil
			}
			if msg.At > 0 {
				lastAt = msg.At
			}
			head := !chatJoins(prev, msg)
			prevCopy := msg
			prev = &prevCopy
			if msg.Live {
				msg.Text = ""
			}
			out = append(out, chatRow{Key: msg.Ref, Kind: "msg", Msg: msg, Head: head, Quoted: quoted[msg.Ref], Thread: threaded[msg.Ref], Sent: sentBy[msg.Ref]})
		}
		if turn.Took != nil {
			out = append(out, chatRow{Key: "took-" + strconv.Itoa(turn.Seq), Kind: "took", Turn: turn})
			prev = nil
		}
		if j := chatJudgeFailures(turn); len(j) > 0 {
			out = append(out, chatRow{Key: "judge-" + strconv.Itoa(turn.Seq), Kind: "judge", Judge: j})
			prev = nil
		}
		if turn.Ended == "fuse" || turn.Ended == "stopped" {
			stoppedText := turn.Ended == "stopped" && slices.ContainsFunc(turn.Replies, func(r GroupReply) bool { return r.State == "stopped" && r.Text != "" })
			if !stoppedText {
				out = append(out, chatRow{Key: "end-" + strconv.Itoa(turn.Seq), Kind: "end", Note: turn.Ended})
			}
			prev = nil
		}
	}
	return out
}

func chatRowText(turns []GroupTurn, ref string) string {
	for _, t := range turns {
		for _, msg := range chatTurnMessages(t) {
			if msg.Ref == ref {
				return msg.Text
			}
		}
	}
	return ""
}

func chatMainRows(m *Model, id string) []chatRow {
	c := chatOf(m)
	c.track()
	m.Thread.Get()
	m.History.Get()
	rows := chatRows(m, m.chatShownTurns(id), c.threadCount, chatSentLabels(m))
	if (c.peek != nil && c.peek.Older) || (c.peek == nil && c.more(id)) {
		rows = append([]chatRow{{Key: "older", Kind: "older"}}, rows...)
	}
	if c.peek != nil && c.peek.Newer {
		rows = append(rows, chatRow{Key: "newer", Kind: "newer"})
	}
	return rows
}
