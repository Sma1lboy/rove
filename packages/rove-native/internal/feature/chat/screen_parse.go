package chat

import (
	"regexp"
	"strconv"
	"strings"
)

type scrRun struct {
	Text string `json:"text"`
	Bold bool   `json:"bold,omitempty"`
	Dim  bool   `json:"dim,omitempty"`
	FG   string `json:"fg,omitempty"`
	BG   string `json:"bg,omitempty"`
}

type scrRow []scrRun

type scrInline struct {
	Text string `json:"text"`
	Bold bool   `json:"bold,omitempty"`
	Code bool   `json:"code,omitempty"`
}

type scrPart struct {
	Kind   string          `json:"kind"`
	Inline []scrInline     `json:"inline,omitempty"`
	Marker string          `json:"marker,omitempty"`
	Depth  int             `json:"depth,omitempty"`
	Lines  []string        `json:"lines,omitempty"`
	Rows   [][][]scrInline `json:"rows,omitempty"`
}

type scrDiff struct {
	Kind string `json:"kind"`
	No   string `json:"no"`
	Text string `json:"text"`
}

type scrBlock struct {
	Kind    string    `json:"kind"`
	Parts   []scrPart `json:"parts,omitempty"`
	Queued  bool      `json:"queued,omitempty"`
	Partial bool      `json:"partial,omitempty"`
	Name    string    `json:"name,omitempty"`
	Arg     string    `json:"arg,omitempty"`
	State   string    `json:"state,omitempty"`
	Result  []string  `json:"result,omitempty"`
	Diff    []scrDiff `json:"diff,omitempty"`
	Text    string    `json:"text,omitempty"`
}

type scrOption struct {
	Label   string `json:"label"`
	Detail  string `json:"detail,omitempty"`
	Current bool   `json:"current,omitempty"`
	Checked *bool  `json:"checked,omitempty"`
	Keys    string `json:"keys"`
}

type scrTab struct {
	Label   string `json:"label"`
	Current bool   `json:"current,omitempty"`
	Done    bool   `json:"done,omitempty"`
	Keys    string `json:"keys"`
}

type scrMenu struct {
	Title   string      `json:"title"`
	Tabs    []scrTab    `json:"tabs,omitempty"`
	Body    []string    `json:"body,omitempty"`
	Options []scrOption `json:"options"`
}

type scrStatus struct {
	Text    string `json:"text"`
	Working bool   `json:"working"`
}

type scrScreen struct {
	Error   string     `json:"error,omitempty"`
	Blocks  []scrBlock `json:"blocks,omitempty"`
	Menu    *scrMenu   `json:"menu,omitempty"`
	Working bool       `json:"working,omitempty"`
	Status  *scrStatus `json:"status,omitempty"`
	Mode    string     `json:"mode,omitempty"`
}

var scrParsers = map[string]func([]scrRow) scrScreen{"claude": parseClaudeScreen, "codex": parseCodexScreen}

// scrSp is JavaScript's \s: the engines pad with no-break spaces too.
const scrSp = `[\s\x{00a0}\p{Z}]`

func scrRe(pattern string) *regexp.Regexp {
	return regexp.MustCompile(strings.NewReplacer(`\S`, `[^\s\x{00a0}\p{Z}]`, `\s`, scrSp).Replace(pattern))
}

var (
	scrRule       = scrRe(`^─{10,}`)
	scrDashes     = scrRe(`^╌{10,}`)
	scrCheckbox   = scrRe(`^\[([ ✔✓x])\] `)
	scrOwnMenuRow = scrRe(`^(?:Tip: |←)`)
	scrNumber     = scrRe(`^\d+\.\s+`)
	scrNumberRow  = scrRe(`^\s*\d+\. `)
	scrNumberAt   = scrRe(`^\s*❯?\s*\d+\. `)
	scrAside      = scrRe(`^\s*·\s`)
	scrAsideHead  = scrRe(`^\s*·\s*`)
)

func scrText(row scrRow) string {
	var b strings.Builder
	for _, run := range row {
		b.WriteString(run.Text)
	}
	return b.String()
}

func scrSlice(text string, from, to int) string {
	r := []rune(text)
	from = max(0, min(from, len(r)))
	to = max(from, min(to, len(r)))
	return string(r[from:to])
}

func scrFrom(text string, from int) string { return scrSlice(text, from, 1<<30) }

// scrIndent is the rune index of the first non-blank, -1 when blank.
func scrIndent(text string, also string) int {
	for i, r := range []rune(text) {
		if strings.TrimSpace(string(r)) != "" && !strings.ContainsRune(also, r) {
			return i
		}
	}
	return -1
}

func scrTrimEnd(text string) string   { return strings.TrimRight(text, " \t\r\n\u00a0") }
func scrTrimStart(text string) string { return strings.TrimLeft(text, " \t\r\n\u00a0") }

func scrRGB(color string) ([3]int, bool) {
	if !strings.HasPrefix(color, "#") {
		return [3]int{}, false
	}
	n, err := strconv.ParseInt(color[1:], 16, 32)
	if err != nil {
		return [3]int{}, false
	}
	return [3]int{int(n >> 16 & 255), int(n >> 8 & 255), int(n & 255)}, true
}

func scrHued(color string) bool {
	if color == "" {
		return false
	}
	v, ok := scrRGB(color)
	if !ok {
		return color != "p0" && color != "p7" && color != "p8" && color != "p15"
	}
	return max(v[0], v[1], v[2])-min(v[0], v[1], v[2]) >= 24
}

func scrGrey(run scrRun) bool {
	if run.Dim || run.FG == "p7" || run.FG == "p8" {
		return true
	}
	v, ok := scrRGB(run.FG)
	if !ok || scrHued(run.FG) {
		return false
	}
	light := float64(v[0]+v[1]+v[2]) / 3
	return light > 70 && light < 200
}

func scrInked(row scrRow) scrRow {
	var out scrRow
	for _, run := range row {
		if strings.TrimSpace(run.Text) != "" {
			out = append(out, run)
		}
	}
	return out
}

func scrAll(row scrRow, ok func(scrRun) bool) bool {
	for _, run := range row {
		if !ok(run) {
			return false
		}
	}
	return true
}

func scrAllGrey(row scrRow) bool {
	inked := scrInked(row)
	return len(inked) > 0 && scrAll(inked, scrGrey)
}

func scrOptionWords(row scrRow, from int) (label, aside string) {
	text := scrText(row)
	cut := len(text)
	if inked := scrInked(row); len(inked) > 0 {
		if last := inked[len(inked)-1]; scrGrey(last) && scrAside.MatchString(last.Text) {
			cut = strings.LastIndex(text, last.Text)
		}
	}
	head := scrSlice(text[:cut], from, 1<<30)
	label = scrNumber.ReplaceAllString(strings.TrimSpace(head), "")
	return label, strings.TrimSpace(scrAsideHead.ReplaceAllString(text[cut:], ""))
}

func scrTabs(row scrRow) []scrTab {
	text := []rune(scrText(row))
	from, lit := 0, -1
	for _, run := range row {
		if scrHued(run.BG) {
			lit = from + scrIndent(run.Text, "")
		}
		from += len([]rune(run.Text))
	}
	isMark := func(i int) bool {
		return i+1 < len(text) && strings.ContainsRune("☐☒✔", text[i]) && text[i+1] == ' '
	}
	var marks []int
	for i := range text {
		if isMark(i) && (len(marks) == 0 || strings.TrimSpace(string(text[i-1])) == "") {
			marks = append(marks, i)
		}
	}
	current := -1
	for i, at := range marks {
		if at == lit {
			current = i
		}
	}
	var out []scrTab
	for i, at := range marks {
		end := len(text)
		if i+1 < len(marks) {
			end = marks[i+1]
		}
		label := strings.TrimSpace(string(text[at+2 : end]))
		if i+1 == len(marks) {
			label = strings.TrimSpace(strings.TrimSuffix(label, "→"))
		}
		keys := ""
		if current >= 0 && i > current {
			keys = strings.Repeat("\x1b[C", i-current)
		} else if current >= 0 {
			keys = strings.Repeat("\x1b[D", current-i)
		}
		out = append(out, scrTab{Label: label, Keys: keys, Current: i == current, Done: text[at] == '☒'})
	}
	return out
}

const scrMenuLookUp = 40

func scrMenuOf(rows []scrRow) (int, *scrMenu) {
	line := func(i int) string {
		if i < 0 {
			return ""
		}
		return scrTrimEnd(scrText(rows[i]))
	}
	isCursor := func(row scrRow) bool {
		inked := scrInked(row)
		return len(inked) > 0 && strings.TrimSpace(inked[0].Text) == "❯" && scrHued(inked[0].FG)
	}
	anchor := -1
	for i, row := range rows {
		if isCursor(row) {
			anchor = i
			break
		}
	}
	if anchor < 0 {
		return 0, nil
	}
	numbered := -1
	for i := range rows {
		if i != anchor && scrNumberRow.MatchString(line(i)) && max(i-anchor, anchor-i) < scrMenuLookUp {
			numbered = i
			break
		}
	}
	sample := numbered
	if scrNumberAt.MatchString(line(anchor)) || numbered < 0 {
		sample = anchor
	}
	labelCol := scrIndent(line(sample), "❯")
	within := func(text string) bool {
		if strings.TrimSpace(text) == "" {
			return false
		}
		lead := strings.Replace(scrSlice(text, 0, labelCol), "❯", " ", 1)
		return scrRule.MatchString(strings.TrimSpace(text)) || strings.TrimSpace(lead) == ""
	}
	top := anchor
	for top > 0 && within(line(top-1)) {
		top--
	}
	for top < anchor && (scrIndent(line(top), "❯") != labelCol || scrRule.MatchString(strings.TrimSpace(line(top)))) {
		top++
	}
	var options []scrOption
	current := 0
	for i := top; i < len(rows) && within(line(i)); i++ {
		text := line(i)
		if scrRule.MatchString(strings.TrimSpace(text)) {
			continue
		}
		row := rows[i]
		at := scrIndent(text, "❯")
		if at > labelCol && len(options) > 0 && scrAllGrey(row) {
			last := &options[len(options)-1]
			if last.Detail != "" {
				last.Detail += " "
			}
			last.Detail += strings.TrimSpace(text)
			continue
		}
		if isCursor(row) {
			current = len(options)
		}
		label, aside := scrOptionWords(row, at)
		option := scrOption{Label: label, Detail: aside}
		if box := scrCheckbox.FindStringSubmatch(label); box != nil {
			checked := box[1] != " "
			option.Label, option.Checked = label[len(box[0]):], &checked
		}
		options = append(options, option)
	}
	if len(options) < 2 {
		return 0, nil
	}
	for i := range options {
		arrow, n := "\x1b[A", current-i
		if i > current {
			arrow, n = "\x1b[B", i-current
		}
		options[i].Keys = strings.Repeat(arrow, n) + "\r"
		options[i].Current = i == current
	}
	start := top
	for i := top - 1; i >= 0 && i >= top-scrMenuLookUp; i-- {
		if scrRule.MatchString(strings.TrimSpace(line(i))) {
			start = i
			break
		}
	}
	var candidates []int
	if start == top {
		candidates = []int{top - 2, top - 1}
	} else {
		for i := start + 1; i < top; i++ {
			candidates = append(candidates, i)
		}
	}
	var above []int
	for _, i := range candidates {
		if i < 0 {
			continue
		}
		text := strings.TrimSpace(line(i))
		banded := false
		for _, run := range rows[i] {
			banded = banded || scrHued(run.BG)
		}
		if text != "" && !scrDashes.MatchString(text) && !scrOwnMenuRow.MatchString(text) && !banded {
			above = append(above, i)
		}
	}
	titleRow := -1
	for _, i := range above {
		if scrAll(scrInked(rows[i]), func(r scrRun) bool { return r.Bold }) {
			titleRow = i
			break
		}
	}
	if titleRow < 0 && len(above) > 0 {
		titleRow = above[len(above)-1]
	}
	if start == top && titleRow >= 0 {
		start = above[0]
	}
	menu := &scrMenu{Options: options}
	for i := start; i < top; i++ {
		if strings.HasPrefix(scrTrimStart(scrText(rows[i])), "←") {
			if tabs := scrTabs(rows[i]); len(tabs) > 1 {
				menu.Tabs = tabs
			}
			break
		}
	}
	if titleRow >= 0 {
		menu.Title = strings.TrimSpace(line(titleRow))
	}
	for _, i := range above {
		if i != titleRow {
			menu.Body = append(menu.Body, strings.TrimSpace(line(i)))
		}
	}
	return start, menu
}
