package chat

import (
	"regexp"
	"strings"
)

const (
	botWake    = "[wake] "
	botCheckin = "[check-in] "
	botQuiet   = "[quiet]"
)

var (
	roveRe      = regexp.MustCompile(`^\[ROVE (PEER|REPORT|WORKER|GATE|ROUTINE)\b[^\]]*\] ?([\s\S]*)$`)
	roveSkipRe  = regexp.MustCompile(`^\[ROVE GATE \S+ skipped\]`)
	roveFromRe  = regexp.MustCompile(`^from task (\S+)`)
	roveRunRe   = regexp.MustCompile(`^"(.*)" run #\d+`)
	roveStateRe = regexp.MustCompile(`\b(succeeded|failed)\b`)
	roveLeadRe  = regexp.MustCompile(`^(?:(?:succeeded|failed):\s*)?(?:#+\s*)?`)
	roveReplyRe = regexp.MustCompile(`(?m)^Answer: (?:\S+ — )?(.+)$`)
	quietTailRe = regexp.MustCompile(`\s*\n\s*\[quiet\]\s*$`)
)

// parseRove reads a message Rove itself typed into the session. kind is
// "rove:<what>" or "rove:peer:<task>"; the row names it in the owner's language.
func parseRove(text string) (kind, status, summary, details string, ok bool) {
	trimmed := strings.TrimSpace(text)
	hit := roveRe.FindStringSubmatch(trimmed)
	if hit == nil {
		return "", "", "", "", false
	}
	what, rest := strings.ToLower(hit[1]), hit[2]
	if roveSkipRe.MatchString(trimmed) {
		return "rove:skip", "", "", "", true
	}
	from, run := "", ""
	if m := roveFromRe.FindStringSubmatch(rest); what == "peer" && m != nil {
		from = m[1]
	}
	if m := roveRunRe.FindStringSubmatch(rest); what == "routine" && m != nil {
		run = m[1]
	}
	if what == "peer" || run != "" {
		_, rest, _ = strings.Cut(rest, "\n")
	}
	body := strings.TrimSpace(rest)
	first := run
	if first == "" {
		first, _, _ = strings.Cut(body, "\n")
	}
	status = roveStateRe.FindString(first)
	summary = roveLeadRe.ReplaceAllString(first, "")
	if a := roveReplyRe.FindStringSubmatch(body); what == "gate" && a != nil {
		summary = a[1]
	}
	if r := []rune(summary); len(r) > 100 {
		summary = string(r[:99]) + "…"
	}
	kind = "rove:" + what
	if from != "" {
		kind += ":" + from
	}
	return kind, status, summary, body, true
}

func saysQuiet(text string) bool { return strings.TrimSpace(text) == botQuiet }

func withoutQuietLine(text string) string { return quietTailRe.ReplaceAllString(text, "") }

// quietFilter drops what a bot was woken for and had nothing to say about.
func quietFilter(raws []RawEntry) []RawEntry {
	quiet := map[int]bool{}
	var turn []RawEntry
	open := false
	finish := func() {
		if !open {
			return
		}
		open = false
		for i := len(turn) - 1; i >= 0; i-- {
			if turn[i].Role == "assistant" && strings.TrimSpace(turn[i].Text) != "" {
				if saysQuiet(turn[i].Text) {
					for _, e := range turn {
						quiet[e.Index] = true
					}
				}
				return
			}
		}
	}
	for _, e := range raws {
		if e.Role == "user" || e.NoticeKind != "" {
			finish()
		}
		unasked := e.Role == "user" && strings.Contains(e.Text, botCheckin)
		for _, k := range []string{"rove:peer", "rove:report", "rove:worker", "rove:routine"} {
			unasked = unasked || strings.HasPrefix(e.NoticeKind, k)
		}
		if unasked {
			turn, open = []RawEntry{e}, true
		} else if open {
			turn = append(turn, e)
		}
	}
	finish()
	out := raws[:0:0]
	for _, e := range raws {
		hidden := quiet[e.Index] ||
			(e.Role == "user" && (strings.HasPrefix(e.Text, botWake) || strings.Contains(e.Text, botCheckin))) ||
			(e.Role == "assistant" && saysQuiet(e.Text) && len(e.Tools) == 0)
		if !hidden {
			out = append(out, e)
		}
	}
	return out
}
