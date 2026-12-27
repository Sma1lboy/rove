package editorui

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/egoist/mygo/ui/richtext"
)

// Blocks are the block types of the menus, in rove-web's order.
var Blocks = []string{"text", "h1", "h2", "h3", "bullets", "numbers", "tasks", "quote", "code", "table", "rule"}

// blockWords are what "/" matches a block by, beside its label.
var blockWords = map[string]string{
	"text": "text paragraph plain 正文 段落", "h1": "h1 heading title 标题 一级", "h2": "h2 heading 标题 二级", "h3": "h3 heading 标题 三级",
	"bullets": "bullets list unordered 列表 无序", "numbers": "numbers ordered list 1. 列表 有序 编号",
	"tasks": "tasks todo checklist checkbox 任务 待办 清单", "quote": "quote blockquote 引用", "code": "code block fence 代码",
	"table": "table grid 表格", "rule": "rule divider line hr 分隔线 横线",
}

// caretParagraph returns the caret's paragraph: its number, range and style.
func (v *RichView) caretParagraph() (i, start, end int, st richtext.ParagraphStyle) {
	_, caret := v.RT.Selection()
	i = v.paraOf(caret)
	start, end = v.paraRange(i)
	return i, start, end, v.paraStyle(i)
}

func (v *RichView) cellBelow() bool {
	_, caret := v.RT.Selection()
	p, start, _, st := v.caretParagraph()
	if st.Row == richtext.NoRow || p+1 >= v.RT.Text().ParagraphCount() || v.paraStyle(p+1).Row == richtext.NoRow {
		return false
	}
	column := 0
	for _, r := range v.runes()[start:min(caret, len(v.runes()))] {
		if r == richtext.CellSeparator {
			column++
		}
	}
	at, end := v.paraRange(p + 1)
	for ; at < end; at++ {
		if v.runes()[at] != richtext.CellSeparator {
			continue
		}
		if column == 0 {
			break
		}
		column--
	}
	v.RT.SetSelection(at, at)
	return true
}

func isSource(st richtext.ParagraphStyle) bool { return st.CodeBlock && st.CodeInfo == sourceInfo }

// blockOf is the block type the caret is in.
func (v *RichView) blockOf() string {
	_, _, _, st := v.caretParagraph()
	switch {
	case st.Row != richtext.NoRow:
		return "table"
	case st.CodeBlock:
		return "code"
	case st.Heading > 0:
		return [...]string{"h1", "h2", "h3"}[min(st.Heading, 3)-1]
	case st.List == richtext.Tasks:
		return "tasks"
	case st.List == richtext.Bullets:
		return "bullets"
	case st.List == richtext.Numbers:
		return "numbers"
	case st.Quote:
		return "quote"
	}
	return "text"
}

func (v *RichView) canHold(block string) bool {
	_, _, _, st := v.caretParagraph()
	switch {
	case st.Row != richtext.NoRow || isSource(st):
		return false
	case st.CodeBlock:
		return block == "code" || block == "text"
	}
	return true
}

// SetBlock turns the selected paragraphs into block, or back to text when they
// already are one.
func (v *RichView) SetBlock(block string) {
	switch block {
	case "text":
		v.RT.FormatParagraphs(func(p *richtext.ParagraphStyle) {
			*p = richtext.ParagraphStyle{ID: p.ID}
		})
	case "h1", "h2", "h3":
		level := int(block[1] - '0')
		if v.blockOf() == block {
			level = 0
		}
		v.RT.SetHeading(level)
	case "bullets":
		v.RT.ToggleList(richtext.Bullets)
	case "numbers":
		v.RT.ToggleList(richtext.Numbers)
	case "tasks":
		v.RT.ToggleList(richtext.Tasks)
	case "quote":
		v.RT.ToggleQuote()
	case "code":
		v.RT.ToggleCodeBlock()
	case "table":
		v.insertParas(tableParas(3, 3))
	case "rule":
		v.insertParas(sourceParas("---"))
	}
}

func tableParas(rows, cols int) []richtext.Paragraph {
	out := make([]richtext.Paragraph, rows)
	for i := range out {
		row := richtext.BodyRow
		if i == 0 {
			row = richtext.HeaderRow
		}
		out[i] = richtext.Paragraph{
			Style: richtext.ParagraphStyle{Row: row, Columns: strings.Repeat("-", cols)},
			Runs:  []richtext.Run{{Text: strings.Repeat("\t", cols-1)}},
		}
	}
	return out
}

// insertParas puts whole blocks after the caret's paragraph, or in its place
// when it is empty, and leaves the caret at their start.
func (v *RichView) insertParas(paras []richtext.Paragraph) {
	i, start, end, st := v.caretParagraph()
	all := parasOf(v.RT.Text())
	with := slices.Clone(paras)
	at := i + 1
	if start == end && st.List == richtext.NoList && !st.CodeBlock && st.Row == richtext.NoRow {
		at = i
		all = slices.Delete(all, i, i+1)
	}
	// A paragraph after, so there is somewhere to go on typing.
	if at >= len(all) {
		with = append(with, richtext.Paragraph{})
	}
	all = slices.Insert(all, at, with...)
	v.replaceAll(all)
	first, _ := v.paraRange(at)
	v.RT.SetSelection(first, first)
}

// replaceAll makes the text paras, one step of undo, the caret staying put.
func (v *RichView) replaceAll(paras []richtext.Paragraph) {
	a, c := v.RT.Selection()
	next := richtext.TextOf(paras...)
	v.RT.Edit(func(e *richtext.Edit) {
		replaceText(e, next)
		e.Select(min(a, next.Len()), min(c, next.Len()))
	})
}

func (v *RichView) Picture(src string) {
	v.RT.Insert(richtext.ParseMarkdown("![](" + strings.ReplaceAll(src, " ", "%20") + ")"))
}

// --- links ---

var siteAddress = regexp.MustCompile(`(?i)^(?:www\.|[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai|app|run|me|co|cn|edu|gov)(?:[/:?#]|$))`)

var linkSchemes = []string{"http://", "https://", "mailto:", "tel:", "/", "./", "../", "#"}

// LinkFrom makes a typed address a link, or "" when it cannot be one.
func LinkFrom(typed string) string {
	text := strings.TrimSpace(typed)
	low := strings.ToLower(text)
	if text == "" || strings.ContainsAny(text, " \n\t") {
		return ""
	}
	for _, p := range linkSchemes {
		if strings.HasPrefix(low, p) {
			return text
		}
	}
	if strings.Contains(text, ":") {
		return ""
	}
	if at := strings.IndexByte(text, '@'); at > 0 && strings.Contains(text[at:], ".") {
		return "mailto:" + text
	}
	if siteAddress.MatchString(text) {
		return "https://" + text
	}
	return text
}

// SetLink links the selection, or inserts the address as a link when nothing is
// selected.
func (v *RichView) SetLink(typed string) bool {
	url := LinkFrom(typed)
	if url == "" {
		return false
	}
	a, c := v.RT.Selection()
	if a == c && v.RT.Formatting().Link == "" {
		v.RT.Insert(richtext.TextOf(richtext.Paragraph{Runs: []richtext.Run{{Text: strings.TrimSpace(typed), Attributes: richtext.Attributes{Link: url}}}}))
		return true
	}
	v.RT.SetLink(url)
	return true
}

// --- tables ---

// tableAt returns the paragraphs of the table holding the caret and the
// caret's row and column in it.
func (v *RichView) tableAt() (paras []richtext.Paragraph, from, to, row, col int, ok bool) {
	i, start, _, st := v.caretParagraph()
	if st.Row == richtext.NoRow {
		return nil, 0, 0, 0, 0, false
	}
	paras = parasOf(v.RT.Text())
	from, to = i, i+1
	for from > 0 && paras[from].Style.Row != richtext.HeaderRow && paras[from-1].Style.Row != richtext.NoRow {
		from--
	}
	for to < len(paras) && paras[to].Style.Row == richtext.BodyRow {
		to++
	}
	_, caret := v.RT.Selection()
	col = strings.Count(string(v.runes()[start:caret]), "\t")
	return paras, from, to, i - from, col, true
}

func cellsOf(p richtext.Paragraph) [][]richtext.Run {
	cells := [][]richtext.Run{nil}
	for _, r := range p.Runs {
		parts := strings.Split(r.Text, "\t")
		for i, part := range parts {
			if i > 0 {
				cells = append(cells, nil)
			}
			if part != "" {
				cells[len(cells)-1] = append(cells[len(cells)-1], richtext.Run{Text: part, Attributes: r.Attributes})
			}
		}
	}
	return cells
}

func joinCells(p richtext.Paragraph, cells [][]richtext.Run) richtext.Paragraph {
	var runs []richtext.Run
	for i, c := range cells {
		if i > 0 {
			runs = append(runs, richtext.Run{Text: "\t"})
		}
		runs = append(runs, c...)
	}
	p.Runs = runs
	return p
}

// TableOp is one of rove-web's table menu entries.
func (v *RichView) TableOp(op string) {
	paras, from, to, row, col, ok := v.tableAt()
	if !ok {
		return
	}
	table := slices.Clone(paras[from:to])
	columns := []byte(table[0].Style.Columns)
	cols := max(len(columns), 1)
	for len(columns) < cols {
		columns = append(columns, '-')
	}
	addColumn := func(at int) {
		at = min(at, cols)
		columns = slices.Insert(columns, at, '-')
		for i := range table {
			cells := cellsOf(table[i])
			table[i] = joinCells(table[i], slices.Insert(cells, min(at, len(cells)), []richtext.Run(nil)))
		}
	}
	addRow := func(at int) {
		blank := tableParas(2, cols)[1]
		blank.Style.ID = table[0].Style.ID
		if at == 0 {
			at = 1 // the header stays first
		}
		table = slices.Insert(table, at, blank)
	}
	switch op {
	case "rowAbove":
		addRow(row)
	case "rowBelow":
		addRow(row + 1)
	case "columnLeft":
		addColumn(col)
	case "columnRight":
		addColumn(col + 1)
	case "alignLeft", "alignCenter", "alignRight":
		if col < len(columns) {
			columns[col] = map[string]byte{"alignLeft": 'l', "alignCenter": 'c', "alignRight": 'r'}[op]
		}
	case "deleteRow":
		if len(table) < 2 {
			return
		}
		table = slices.Delete(table, row, row+1)
		table[0].Style.Row = richtext.HeaderRow
	case "deleteColumn":
		if cols < 2 || col >= cols {
			return
		}
		columns = slices.Delete(columns, col, col+1)
		for i := range table {
			cells := cellsOf(table[i])
			if col < len(cells) {
				table[i] = joinCells(table[i], slices.Delete(cells, col, col+1))
			}
		}
	case "deleteTable":
		table = []richtext.Paragraph{{}}
	}
	if op != "deleteTable" {
		for i := range table {
			table[i].Style.Columns = string(columns)
		}
	}
	v.replaceAll(slices.Concat(paras[:from], table, paras[to:]))
}

// --- headings ---

type richHeading struct {
	index, level int
	text         string
}

func (v *RichView) headings() []richHeading {
	var out []richHeading
	for i, p := range v.RT.Text().Paragraphs() {
		if p.Style.Heading == 0 {
			continue
		}
		var b strings.Builder
		for _, r := range p.Runs {
			b.WriteString(r.Text)
		}
		if text := strings.TrimSpace(b.String()); text != "" {
			out = append(out, richHeading{i, p.Style.Heading, text})
		}
	}
	return out
}

// replaceText puts next in the whole text's place. Replace drops the
// paragraphs' styles' IDs, by which saving finds what kept its own Markdown.
func replaceText(e *richtext.Edit, next richtext.Text) {
	e.Replace(0, e.Text().Len(), next)
	at := 0
	for _, p := range next.Paragraphs() {
		e.FormatParagraphs(at, at, func(st *richtext.ParagraphStyle) { *st = p.Style })
		for _, r := range p.Runs {
			at += utf8.RuneCountInString(r.Text)
		}
		at++
	}
}
