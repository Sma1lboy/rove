package chat

import (
	"slices"
	"strings"
)

var (
	scrApproveTitle = scrRe(`^Would you like to (run the following command|make the following edits)\?$`)
	scrApproveYes   = scrRe(`^[› ] 1\. Yes, proceed \(y\)$`)
	scrApproveNo    = scrRe(`^[› ] \d\. No, and tell Codex what to do differently \(esc\)$`)
	scrCodexBusy    = scrRe(`^[•◦] .+ \((?:\d+[hms] ?)+ • esc to interrupt\)`)
	scrCodexFooter  = scrRe(`^(?: {2}|.* · )esc to interrupt(?: {2}|$)`)
	scrCodexPrompt  = scrRe(`^›(?: |$)`)
	scrReplyTop     = scrRe(`^ {2}[^\s└│]`)
	scrCodexAction  = scrRe(`^(Ran|Explored|Edited|Added|Deleted|Called|Running)\b`)
	scrCodexLead    = scrRe(`^[■•›◦] `)
	scrCodexBullet  = scrRe(`^[•›]`)
)

func scrLastLine(lines []string, matches func(string) bool) int {
	for i := len(lines) - 1; i >= 0; i-- {
		if matches(lines[i]) {
			return i
		}
	}
	return -1
}

func scrApproval(lines []string) *scrMenu {
	if len(lines) == 0 || strings.TrimSpace(lines[len(lines)-1]) != "Press enter to confirm or esc to cancel" {
		return nil
	}
	start := scrLastLine(lines, func(l string) bool { return strings.HasPrefix(l, "  Would you like to ") })
	if start < 0 {
		return nil
	}
	gap := slices.Index(lines[start:], "")
	if gap < 0 {
		return nil
	}
	gap += start
	var head []string
	for _, l := range lines[start:gap] {
		head = append(head, strings.TrimSpace(l))
	}
	title := strings.Join(head, " ")
	if !scrApproveTitle.MatchString(title) {
		return nil
	}
	choices := -1
	for i := gap + 1; i < len(lines); i++ {
		if scrApproveYes.MatchString(lines[i]) {
			choices = i
			break
		}
	}
	if choices < 0 || !slices.ContainsFunc(lines[choices:], func(l string) bool { return strings.HasPrefix(l, "› ") }) {
		return nil
	}
	deny := ""
	for _, l := range strings.Split(strings.ReplaceAll(strings.Join(lines[choices:], "\n"), "\n     ", " "), "\n") {
		if scrApproveNo.MatchString(l) {
			deny = l
			break
		}
	}
	allow := lines[choices]
	if deny == "" {
		return nil
	}
	var body []string
	for _, l := range lines[gap:choices] {
		if strings.TrimSpace(l) != "" {
			if strings.Contains(l, "…") {
				return nil
			}
			body = append(body, scrFrom(l, 2))
		}
	}
	if len(body) == 0 {
		return nil
	}
	cut := func(s string, head, tail int) string { return scrSlice(s, head, len([]rune(s))-tail) }
	return &scrMenu{Title: title, Body: body, Options: []scrOption{
		{Label: cut(allow, 5, 4), Keys: "y"},
		{Label: cut(deny, 5, 6), Keys: "\x1b"},
	}}
}

func scrDivides(line string) bool { return line == "" || scrRule.MatchString(line) }

func scrStatusLine(lines []string) int {
	at := scrLastLine(lines, scrCodexBusy.MatchString)
	if at < 0 {
		return -1
	}
	for _, l := range lines[at+1:] {
		if scrCodexBullet.MatchString(l) {
			break
		}
		if scrReplyTop.MatchString(l) {
			return -1
		}
	}
	return at
}

func scrFooterWorking(lines []string, prompt int) bool {
	if prompt < 0 || !scrCodexFooter.MatchString(lines[len(lines)-1]) {
		return false
	}
	return prompt+1 <= len(lines)-1 && slices.ContainsFunc(lines[prompt+1:len(lines)-1], scrDivides)
}

func scrReplyStart(rows []scrRow, lines []string) int {
	lead := scrLastLine(lines, scrCodexLead.MatchString)
	if lead >= 0 && !scrCodexPrompt.MatchString(lines[lead]) {
		return lead
	}
	gap := 0
	if lead >= 0 {
		if gap = slices.Index(lines[lead:], ""); gap >= 0 {
			gap += lead
		}
	}
	if lead > 0 || gap < 0 {
		return -1
	}
	for i := gap; i < len(lines); i++ {
		if lines[i] != "" {
			if scrReplyTop.MatchString(lines[i]) && !slices.ContainsFunc(rows[i], func(r scrRun) bool { return r.BG != "" }) {
				return i
			}
			return -1
		}
	}
	return -1
}

func parseCodexScreen(rows []scrRow) scrScreen {
	var lines []string
	for _, row := range rows {
		lines = append(lines, scrTrimEnd(scrText(row)))
	}
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	menu := scrApproval(lines)
	prompt := scrLastLine(lines, scrCodexPrompt.MatchString)
	busy := scrStatusLine(lines)
	chat := scrScreen{Menu: menu, Working: menu == nil && (busy >= 0 || scrFooterWorking(lines, prompt))}
	if chat.Working {
		text := ""
		if busy >= 0 {
			text, _, _ = strings.Cut(scrFrom(lines[busy], 2), " (")
		}
		chat.Status = &scrStatus{Text: text, Working: true}
	}
	if menu != nil {
		return chat
	}
	end := len(lines)
	if busy >= 0 {
		end = busy
	} else if prompt >= 0 {
		end = prompt
	}
	for end > 0 && scrDivides(lines[end-1]) {
		end--
	}
	visible := lines[:end]
	at := scrReplyStart(rows, visible)
	if at < 0 || strings.HasPrefix(visible[at], "◦ ") {
		return chat
	}
	lead := visible[at]
	first := visible[at:]
	if gap := slices.Index(first, ""); gap >= 0 {
		first = first[:gap]
	}
	var said []string
	for _, l := range first {
		said = append(said, strings.TrimSpace(scrFrom(l, 2)))
	}
	text := strings.Join(said, " ")
	if strings.HasPrefix(lead, "■ ") {
		chat.Error = text
		return chat
	}
	if !chat.Working || (strings.HasPrefix(lead, "• ") && scrCodexAction.MatchString(text)) {
		return chat
	}
	chat.Blocks = []scrBlock{{Kind: "text", Parts: scrParts(rows[at:end], func(row scrRow) bool {
		return scrAll(row, func(r scrRun) bool { return r.FG != "" || strings.TrimSpace(r.Text) == "" })
	})}}
	return chat
}
