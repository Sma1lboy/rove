package chat

import (
	"regexp"
	"slices"
	"strings"
)

var (
	scrLogo      = scrRe(`^\s*[▐▛▜▝▘▗▖█▀▄]`)
	scrStatusRe  = scrRe(`^[✻✢✳✶✽✺✹·*∗] \S`)
	scrToolRe    = scrRe(`^[⏺●] ([A-Za-z][\w.:\- ]*?)\((.*)$`)
	scrItem      = scrRe(`^(\s*)([-•]|\d+[.)]) `)
	scrDiffRe    = scrRe(`^\s*(\d+) ([+-])(.*)$`)
	scrHint      = scrRe(`(?i)\s*\((?:ctrl|shift|alt|esc)\b[^)]*\)\s*$`)
	scrCJK       = scrRe(`[\x{2E80}-\x{9FFF}\x{3000}-\x{303F}\x{FF00}-\x{FFEF}]`)
	scrBareNo    = scrRe(`^\s*\d+\s*$`)
	scrIndented  = scrRe(`^ {2}\S`)
	scrMidDot    = scrRe(`^\s*·\s`)
	scrPalette   = scrRe(`^p\d+$`)
	scrWrapped   = scrRe(`^\s+[+-](.*)$`)
	scrHang      = scrRe(`^\s*⎿\s*(.*)$`)
	scrHangLead  = scrRe(`^\s*⎿`)
	scrUserRow   = scrRe(`^[❯!] `)
	scrLeadTool  = scrRe(`^[⏺● ] \S`)
	scrBullet    = scrRe(`^[⏺●] `)
	scrNotice    = scrRe(`^\s{4,}`)
	scrBoxed     = scrRe(`^\s*[╭│╰]`)
	scrOwnResult = scrRe(`^Allowed by auto mode$`)
	scrQueued    = scrRe(`\bto send now$`)
	scrOwnHang   = scrRe(`^\d+ skills? available$`)
	scrEscHint   = scrRe(`·\s*(?:esc|ctrl\+c)(?:\s|…|$)|\b(?:esc|ctrl\+c) to inter`)
)

const scrLead = 2

func scrGreyLed(row scrRow) bool {
	inked := scrInked(row)
	return len(inked) > 0 && inked[0].FG != "" && scrGrey(inked[0])
}

func scrUnpilled(row scrRow) scrRow {
	if len(row) == 0 || row[0].BG != "" {
		return row
	}
	var out scrRow
	for _, run := range row {
		if run.BG == "" || scrHued(run.BG) {
			out = append(out, run)
		}
	}
	return out
}

func scrNumbered(row scrRow) (no, text string, ok bool) {
	lead := slices.IndexFunc(row, func(r scrRun) bool { return strings.TrimSpace(r.Text) != "" })
	if lead < 0 || !row[lead].Dim || !scrBareNo.MatchString(row[lead].Text) {
		return "", "", false
	}
	return strings.TrimSpace(row[lead].Text), scrTrimEnd(scrText(row[lead+1:])), true
}

func scrBanded(row scrRow) bool { return len(row) > 0 && row[0].BG != "" }

func scrTone(color string) string {
	if color == "p2" || color == "p10" {
		return "green"
	}
	if color == "p1" || color == "p9" {
		return "red"
	}
	v, ok := scrRGB(color)
	if !ok || !scrHued(color) {
		return ""
	}
	if v[1] > v[0] {
		return "green"
	}
	return "red"
}

func scrTint(row scrRow) string {
	for _, run := range row {
		switch scrTone(run.BG) {
		case "green":
			return "add"
		case "red":
			return "del"
		}
	}
	return ""
}

func scrAppend(into []scrInline, piece scrInline) []scrInline {
	if n := len(into); n > 0 && into[n-1].Bold == piece.Bold && into[n-1].Code == piece.Code {
		into[n-1].Text += piece.Text
	} else if piece.Text != "" {
		into = append(into, piece)
	}
	return into
}

func scrInlineOf(row scrRow, from int, to ...int) []scrInline {
	end := 1 << 30
	if len(to) > 0 {
		end = to[0]
	}
	var out []scrInline
	at := 0
	for _, run := range row {
		text := scrSlice(run.Text, from-at, end-at)
		at += len([]rune(run.Text))
		if text == "" || (scrGrey(run) && scrMidDot.MatchString(text)) {
			continue
		}
		out = scrAppend(out, scrInline{Text: text, Bold: run.Bold, Code: scrHued(run.FG) && !run.Bold})
	}
	for len(out) > 0 && strings.TrimSpace(out[0].Text) == "" {
		out = out[1:]
	}
	for len(out) > 0 && strings.TrimSpace(out[len(out)-1].Text) == "" {
		out = out[:len(out)-1]
	}
	if len(out) > 0 {
		out[0].Text = scrTrimStart(out[0].Text)
		out[len(out)-1].Text = scrTrimEnd(out[len(out)-1].Text)
	}
	return out
}

func scrJoin(into, more []scrInline) []scrInline {
	if len(into) > 0 && len(more) > 0 {
		last := into[len(into)-1]
		before, after := []rune(last.Text), []rune(more[0].Text)
		if len(before) > 0 && len(after) > 0 &&
			!(scrCJK.MatchString(string(before[len(before)-1])) && scrCJK.MatchString(string(after[0]))) {
			space := scrInline{Text: " "}
			if last.Bold == more[0].Bold && last.Code == more[0].Code {
				space = scrInline{Text: " ", Bold: last.Bold, Code: last.Code}
			}
			into = scrAppend(into, space)
		}
	}
	for _, piece := range more {
		into = scrAppend(into, piece)
	}
	return into
}

func scrTable(rows []scrRow) scrPart {
	var out [][][]scrInline
	open := false
	for _, row := range rows {
		text := scrText(row)
		if !strings.HasPrefix(scrTrimStart(text), "│") {
			open = false
			continue
		}
		var bars []int
		for i, ch := range []rune(text) {
			if ch == '│' {
				bars = append(bars, i)
			}
		}
		var cells [][]scrInline
		for i := 0; i+1 < len(bars); i++ {
			cells = append(cells, scrInlineOf(row, bars[i]+1, bars[i+1]))
		}
		if !open {
			out, open = append(out, cells), true
			continue
		}
		into := out[len(out)-1]
		for i, cell := range cells {
			if i == len(into) {
				into = append(into, nil)
			}
			into[i] = scrJoin(into[i], cell)
		}
		out[len(out)-1] = into
	}
	return scrPart{Kind: "table", Rows: out}
}

func scrParts(rows []scrRow, isCode func(scrRow) bool) []scrPart {
	var parts []scrPart
	open := -1 // index of the part that takes continuation lines
	for i := 0; i < len(rows); i++ {
		row := rows[i]
		text := scrTrimEnd(scrFrom(scrText(row), scrLead))
		last := len(parts) - 1
		if text == "" {
			open = -1
			if last >= 0 && parts[last].Kind == "code" &&
				slices.ContainsFunc(rows[i+1:], func(r scrRow) bool { return strings.TrimSpace(scrText(r)) != "" }) {
				parts = append(parts, scrPart{Kind: "code"})
			}
			continue
		}
		if strings.HasPrefix(scrTrimStart(text), "┌") {
			stop := len(rows) - 1
			for j := i + 1; j < len(rows); j++ {
				if strings.HasPrefix(scrTrimStart(scrText(rows[j])), "└") {
					stop = j
					break
				}
			}
			parts = append(parts, scrTable(rows[i:stop+1]))
			open, i = -1, stop
			continue
		}
		if isCode(row) || (last >= 0 && parts[last].Kind == "code" && open < 0) {
			if last >= 0 && parts[last].Kind == "code" {
				parts[last].Lines = append(parts[last].Lines, text)
			} else {
				parts = append(parts, scrPart{Kind: "code", Lines: []string{text}})
			}
			open = -1
			continue
		}
		if strings.HasPrefix(text, "▎") {
			said := scrInlineOf(row, scrLead+1)
			if last >= 0 && parts[last].Kind == "quote" && open >= 0 {
				parts[open].Inline = scrJoin(parts[open].Inline, said)
			} else {
				parts = append(parts, scrPart{Kind: "quote", Inline: said})
				open = len(parts) - 1
			}
			continue
		}
		if item := scrItem.FindStringSubmatch(text); item != nil {
			parts = append(parts, scrPart{Kind: "item", Marker: item[2], Depth: len([]rune(item[1])) / 2,
				Inline: scrInlineOf(row, scrLead+len([]rune(item[0])))})
			open = len(parts) - 1
		} else if open >= 0 {
			parts[open].Inline = scrJoin(parts[open].Inline, scrInlineOf(row, scrLead))
		} else {
			parts = append(parts, scrPart{Kind: "para", Inline: scrInlineOf(row, scrLead)})
			open = len(parts) - 1
		}
	}
	return slices.DeleteFunc(parts, func(p scrPart) bool { return p.Kind == "code" && len(p.Lines) == 0 })
}

type scrDraft struct {
	scrBlock
	rows []scrRow
	hung bool
}

func scrNewTool(name, arg, state string) *scrDraft {
	return &scrDraft{scrBlock: scrBlock{Kind: "tool", Name: name, Arg: arg, State: state}}
}

func (cur *scrDraft) toolLine(row scrRow, text string, wasBlank bool, drafts []*scrDraft) []*scrDraft {
	tint := scrTint(row)
	line := scrDiffRe.FindStringSubmatch(text)
	var wrapped []string
	if tint != "" {
		wrapped = scrWrapped.FindStringSubmatch(text)
	}
	no, context, numbered := scrNumbered(row)
	switch {
	case wrapped != nil && len(cur.Diff) > 0:
		cur.Diff[len(cur.Diff)-1].Text += scrTrimEnd(wrapped[1])
	case line != nil && tint != "":
		cur.Diff = append(cur.Diff, scrDiff{Kind: tint, No: line[1], Text: scrTrimEnd(line[3])})
	case numbered:
		cur.Diff = append(cur.Diff, scrDiff{Kind: "ctx", No: no, Text: context})
	case !(wasBlank && scrGreyLed(row) && scrIndented.MatchString(text)):
		said := scrHint.ReplaceAllString(strings.TrimSpace(text), "")
		if cur.hung && said != "" {
			cur.Result = append(cur.Result, said)
		} else if !cur.hung {
			cur.Arg = strings.TrimSuffix(cur.Arg+strings.TrimSpace(text), ")")
		}
	default:
		drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "note", Text: scrHint.ReplaceAllString(strings.TrimSpace(text), "")}})
	}
	return drafts
}

func scrDrafts(rows []scrRow, width int) []*scrDraft {
	var drafts []*scrDraft
	blankBefore := true
	for _, raw := range rows {
		row := scrUnpilled(raw)
		text := scrTrimEnd(scrText(row))
		length := len([]rune(text))
		if float64(scrIndent(text, "")) > float64(width)/3 && length >= width-2 {
			continue
		}
		var cur *scrDraft
		if len(drafts) > 0 {
			cur = drafts[len(drafts)-1]
		}
		kind := ""
		if cur != nil {
			kind = cur.Kind
		}
		if text == "" {
			if kind == "user" || kind == "text" {
				cur.rows = append(cur.rows, row)
			}
			blankBefore = true
			continue
		}
		wasBlank := blankBefore
		blankBefore = false
		if scrLogo.MatchString(text) {
			continue
		}
		if kind == "user" && scrQueued.MatchString(text) {
			for i := len(drafts) - 1; i >= 0 && drafts[i].Kind == "user"; i-- {
				drafts[i].Queued = true
			}
			continue
		}
		if scrUserRow.MatchString(text) && scrBanded(row) {
			drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "user"}, rows: []scrRow{row}})
			continue
		}
		if !scrHangLead.MatchString(text) && scrLeadTool.MatchString(text) && len(row) > 0 &&
			len([]rune(row[0].Text)) == 1 && row[0].FG != "" && scrGrey(row[0]) {
			drafts = append(drafts, scrNewTool("", scrFrom(text, scrLead), "running"))
			continue
		}
		if scrBullet.MatchString(text) {
			state := "running"
			switch scrTone(row[0].FG) {
			case "green":
				state = "ok"
			case "red":
				state = "failed"
			}
			call := scrToolRe.FindStringSubmatch(text)
			named := call != nil && slices.ContainsFunc(row, func(r scrRun) bool { return r.Bold && strings.TrimSpace(r.Text) == call[1] })
			if named {
				drafts = append(drafts, scrNewTool(call[1], strings.TrimSuffix(call[2], ")"), state))
			} else {
				drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "text"}, rows: []scrRow{row}})
			}
			continue
		}
		if hang := scrHang.FindStringSubmatch(text); hang != nil {
			said := scrHint.ReplaceAllString(hang[1], "")
			if kind == "user" || kind == "text" {
				if said != "" && !scrOwnHang.MatchString(said) {
					drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "note", Text: said}})
				}
				continue
			}
			tool := cur
			if kind != "tool" {
				arg := ""
				if kind == "note" {
					arg, drafts = cur.Text, drafts[:len(drafts)-1]
				}
				tool = scrNewTool("", arg, "running")
				drafts = append(drafts, tool)
			}
			tool.hung = true
			if said != "" && !scrOwnResult.MatchString(said) {
				tool.Result = append(tool.Result, said)
			}
			continue
		}
		if !strings.HasPrefix(text, strings.Repeat(" ", scrLead)) {
			continue
		}
		if kind == "tool" {
			drafts = cur.toolLine(row, text, wasBlank, drafts)
			continue
		}
		note := scrHint.ReplaceAllString(strings.TrimSpace(text), "")
		switch {
		case kind == "note" && !wasBlank && scrAllGrey(row):
			cur.Text += " " + strings.TrimSpace(text)
		case wasBlank && scrGreyLed(row) && !scrBanded(row) && scrIndented.MatchString(text):
			drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "note", Text: note}})
		case (kind == "user" && scrBanded(row)) || kind == "text":
			cur.rows = append(cur.rows, row)
		default:
			drafts = append(drafts, &scrDraft{scrBlock: scrBlock{Kind: "text", Partial: true}, rows: []scrRow{row}})
		}
	}
	return drafts
}

func scrFinish(drafts []*scrDraft, truecolor bool) []scrBlock {
	var out []scrBlock
	for _, d := range drafts {
		switch d.Kind {
		case "note":
			out = append(out, d.scrBlock)
		case "tool":
			if d.Name == "" && d.Arg == "" {
				continue
			}
			if slices.ContainsFunc(d.Diff, func(l scrDiff) bool { return l.Kind != "ctx" }) {
				for i := range d.Diff {
					if d.Diff[i].Kind == "ctx" {
						d.Diff[i].Text = strings.TrimPrefix(d.Diff[i].Text, " ")
					}
				}
			}
			out = append(out, d.scrBlock)
		default:
			d.Parts = scrParts(d.rows, func(row scrRow) bool {
				return truecolor && slices.ContainsFunc(row, func(r scrRun) bool { return scrPalette.MatchString(r.FG) })
			})
			if len(d.Parts) > 0 {
				out = append(out, d.scrBlock)
			}
		}
	}
	return out
}

func scrFrame(rows []scrRow) (int, *scrStatus) {
	var rules []int
	for i, row := range rows {
		if scrRule.MatchString(scrText(row)) {
			rules = append(rules, i)
		}
	}
	if len(rules) < 2 {
		return len(rows), nil
	}
	rule := rules[len(rules)-2]
	width := len([]rune(scrTrimEnd(scrText(rows[rule]))))
	end, seen := rule, 0
	for i := rule - 1; i >= 0 && seen < 8; i-- {
		text := scrTrimEnd(scrText(rows[i]))
		if strings.TrimSpace(text) == "" {
			continue
		}
		seen++
		if scrStatusRe.MatchString(text) {
			return i, &scrStatus{Text: strings.TrimSpace(scrFrom(text, 2)), Working: strings.Contains(text, "…")}
		}
		notice := scrNotice.MatchString(text) && len([]rune(text)) >= width-2
		boxed := scrBoxed.MatchString(text)
		if !notice && !boxed && !scrHangLead.MatchString(text) {
			break
		}
		if notice || boxed {
			end = i
		}
	}
	return end, nil
}

var scrModes = []struct {
	said *regexp.Regexp
	mode string
}{
	{scrRe(`\bplan mode on\b`), "plan"},
	{scrRe(`\baccept edits on\b`), "acceptEdits"},
	{scrRe(`\bbypass permissions on\b`), "bypass"},
	{scrRe(`\bauto mode on\b`), "auto"},
}

func parseClaudeScreen(screen []scrRow) scrScreen {
	rows := screen
	start, menu := scrMenuOf(screen)
	if menu != nil {
		rows = screen[:start]
	}
	end, status := scrFrame(rows)
	truecolor := false
	width, lastRule := 0, -1
	for i, row := range screen {
		truecolor = truecolor || slices.ContainsFunc(row, func(r scrRun) bool { return strings.HasPrefix(r.FG, "#") })
		text := scrText(row)
		width = max(width, len([]rune(text)))
		if scrRule.MatchString(text) {
			lastRule = i
		}
	}
	blocks := scrFinish(scrDrafts(rows[:end], width), truecolor)
	var footer []string
	for _, row := range screen[lastRule+1:] {
		footer = append(footer, scrText(row))
	}
	working := (status != nil && status.Working) || scrEscHint.MatchString(strings.Join(footer, " "))
	if status != nil && !working {
		for i := range blocks {
			if blocks[i].Kind == "tool" && blocks[i].State == "running" {
				blocks[i].State = "ok"
			}
		}
	}
	mode := ""
	if lastRule != -1 {
		mode = "ask"
		for _, m := range scrModes {
			if m.said.MatchString(strings.Join(footer, " ")) {
				mode = m.mode
				break
			}
		}
	}
	return scrScreen{Blocks: blocks, Status: status, Menu: menu, Working: working, Mode: mode}
}
