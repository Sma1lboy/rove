package editorui

import (
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui/markdown/parser"
	"github.com/egoist/mygo/ui/richtext"
)

// The rich editor only knows the Markdown it can write back. A file opened in
// it is cut into top-level blocks, each paragraph is tagged with its block, and
// saving rewrites only the blocks that changed: everything else keeps its own
// bytes. Blocks the editor cannot hold show as source and save verbatim.

const sourceInfo = "source"

type mdPiece struct {
	raw, gap string
	paras    []richtext.Paragraph
}

type mdDoc struct {
	lead, tail string
	crlf       bool
	pieces     []mdPiece
}

type span struct {
	from, to   int
	source     bool
	item       bool
	definition bool
}

var (
	listMarker = regexp.MustCompile(`^([-*+]|\d{1,9}[.)])( |\t|$)`)
	listStart  = regexp.MustCompile(` start="\d+"`)
	// richtext escapes every "!"; only one before "[" would make an image.
	needlessBang = regexp.MustCompile(`\\!([^\[]|$)`)
)

func mdParse(src string) *parser.Document {
	d := parser.New(parser.Default | parser.ExtFrontmatter)
	d.Set(src)
	return d
}

func mdSpans(src string) []span {
	d := mdParse(src)
	var out []span
	at := 0
	add := func(i int, item bool) {
		b := d.Block(i)
		from, to := b.Start, b.End
		line := strings.LastIndexByte(src[:from], '\n') + 1
		if line >= at && strings.TrimSpace(src[line:from]) == "" {
			from = line
		}
		from, to = max(from, at), min(max(to, from), len(src))
		if to > 0 && to < len(src) && src[to-1] != '\n' {
			// A block's end can stop short of its line's closing marks.
			if nl := strings.IndexByte(src[to:], '\n'); nl >= 0 {
				to += nl
			} else {
				to = len(src)
			}
		}
		to = from + len(strings.TrimRight(src[from:to], " \t\n"))
		if to <= from {
			return
		}
		kind := b.Kind
		s := span{from: from, to: to, item: item,
			source:     kind == parser.Frontmatter || kind == parser.HTMLBlock || kind == parser.FootnoteDefinition || kind == parser.MathBlock || kind == parser.ThematicBreak,
			definition: kind == parser.FootnoteDefinition}
		if gap := src[at:from]; strings.TrimSpace(gap) != "" {
			text := strings.Trim(gap, " \t\n")
			start := at + strings.Index(gap, text)
			out = append(out, span{from: start, to: start + len(text), source: true, definition: true})
		}
		out = append(out, s)
		at = to
	}
	for i := range d.Children(0) {
		if d.Block(i).Kind == parser.List {
			for k := range d.Children(i) {
				add(k, true)
			}
			continue
		}
		add(i, false)
	}
	if rest := strings.Trim(src[at:], " \t\n"); rest != "" {
		start := at + strings.Index(src[at:], rest)
		out = append(out, span{from: start, to: start + len(rest), source: true, definition: true})
	}
	return out
}

func mdHTML(src string) string {
	return listStart.ReplaceAllString(mdParse(src).HTML(), "")
}

func sourceParas(raw string) []richtext.Paragraph {
	var out []richtext.Paragraph
	for _, line := range strings.Split(raw, "\n") {
		p := richtext.Paragraph{Style: richtext.ParagraphStyle{CodeBlock: true, CodeInfo: sourceInfo}}
		if line != "" {
			p.Runs = []richtext.Run{{Text: line}}
		}
		out = append(out, p)
	}
	return out
}

func parasOf(t richtext.Text) []richtext.Paragraph {
	var out []richtext.Paragraph
	for _, p := range t.Paragraphs() {
		out = append(out, richtext.Paragraph{Style: p.Style, Runs: slices.Clone(p.Runs)})
	}
	return out
}

// openMarkdown returns src cut into blocks and the text the editor shows.
func openMarkdown(src string) (mdDoc, richtext.Text) {
	d := mdDoc{crlf: strings.Contains(src, "\r\n")}
	if d.crlf {
		src = strings.ReplaceAll(src, "\r\n", "\n")
	}
	spans := mdSpans(src)
	if len(spans) == 0 {
		d.lead = src
		return d, richtext.NewText("")
	}
	d.lead, d.tail = src[:spans[0].from], src[spans[len(spans)-1].to:]
	defs := ""
	for _, s := range spans {
		if s.definition {
			defs += "\n\n" + src[s.from:s.to]
		}
	}
	var all []richtext.Paragraph
	for i, s := range spans {
		raw := src[s.from:s.to]
		piece := mdPiece{raw: raw}
		if i+1 < len(spans) {
			piece.gap = src[s.to:spans[i+1].from]
		}
		if !s.source {
			t := richtext.ParseMarkdown(raw + defs)
			paras := parasOf(t)
			// Footnote bodies come with the definitions; only the block's own.
			own := len(paras)
			if defs != "" {
				own = max(0, own-len(parasOf(richtext.ParseMarkdown(defs))))
				if strings.TrimSpace(richtext.ParseMarkdown(defs).String()) == "" {
					own = len(paras)
				}
			}
			paras = paras[:own]
			canon := richtext.TextOf(paras...).Markdown()
			if len(paras) > 0 && mdHTML(canon+defs) == mdHTML(raw+defs) {
				piece.paras = paras
			}
		}
		if piece.paras == nil {
			piece.paras = sourceParas(raw)
		}
		for _, p := range piece.paras {
			p.Style.ID = strconv.Itoa(len(d.pieces))
			all = append(all, p)
		}
		d.pieces = append(d.pieces, piece)
	}
	return d, richtext.TextOf(all...)
}

func sameParas(a, b []richtext.Paragraph) bool {
	return slices.EqualFunc(a, b, func(x, y richtext.Paragraph) bool {
		return x.Style == y.Style && slices.Equal(x.Runs, y.Runs)
	})
}

func emptyBody(p richtext.Paragraph) bool {
	return p.Style == (richtext.ParagraphStyle{}) && len(p.Runs) == 0
}

// joins reports whether b continues the Markdown block a is in.
func joins(a, b richtext.Paragraph) bool {
	switch {
	case a.Style.CodeBlock && b.Style.CodeBlock:
		return a.Style.CodeInfo == b.Style.CodeInfo
	case a.Style.Row != richtext.NoRow:
		return b.Style.Row == richtext.BodyRow
	}
	return a.Style.Quote && b.Style.Quote
}

type mdGroup struct {
	piece int // -1: typed anew
	paras []richtext.Paragraph
}

// save returns the file for the editor's text.
func (d *mdDoc) save(t richtext.Text) string {
	var groups []mdGroup
	seen := map[int]bool{}
	for _, p := range parasOf(t) {
		id, err := strconv.Atoi(p.Style.ID)
		if err != nil || id < 0 || id >= len(d.pieces) {
			id = -1
		}
		p.Style.ID = ""
		if n := len(groups); n > 0 && groups[n-1].piece == id {
			groups[n-1].paras = append(groups[n-1].paras, p)
			continue
		}
		if seen[id] {
			id = -1
		}
		seen[id] = id >= 0
		if n := len(groups); id < 0 && n > 0 && groups[n-1].piece < 0 {
			groups[n-1].paras = append(groups[n-1].paras, p)
			continue
		}
		groups = append(groups, mdGroup{piece: id, paras: []richtext.Paragraph{p}})
	}
	kept := func(g mdGroup) bool { return g.piece >= 0 && sameParas(g.paras, d.pieces[g.piece].paras) }

	type chunk struct {
		first, last int // pieces, -1: none
		changed     bool
		paras       []richtext.Paragraph
		marker      string
	}
	var chunks []chunk
	for _, g := range groups {
		if !kept(g) && !slices.ContainsFunc(g.paras, func(p richtext.Paragraph) bool { return !emptyBody(p) }) {
			continue
		}
		c := chunk{first: g.piece, last: g.piece, changed: !kept(g), paras: g.paras}
		if g.piece >= 0 {
			c.marker = listMarker.FindString(d.pieces[g.piece].raw)
		}
		if n := len(chunks); n > 0 {
			prev := &chunks[n-1]
			// Two source blocks of the file stay apart.
			apart := c.paras[0].Style.CodeInfo == sourceInfo && prev.last >= 0 && c.first >= 0
			if !apart && (prev.changed || c.changed) && joins(prev.paras[len(prev.paras)-1], c.paras[0]) {
				prev.changed = true
				prev.paras = append(prev.paras, c.paras...)
				if c.last >= 0 {
					prev.last = c.last
				}
				continue
			}
		}
		chunks = append(chunks, c)
	}

	var b strings.Builder
	b.WriteString(d.lead)
	marker := ""
	for i, c := range chunks {
		if i > 0 {
			prev := chunks[i-1]
			switch {
			case prev.last >= 0 && c.first == prev.last+1:
				b.WriteString(d.pieces[prev.last].gap)
			case prev.paras[len(prev.paras)-1].Style.List != richtext.NoList && c.paras[0].Style.List != richtext.NoList:
				b.WriteByte('\n')
			default:
				b.WriteString("\n\n")
			}
		}
		if c.paras[0].Style.List == richtext.NoList {
			marker = ""
		} else if c.marker != "" {
			marker = c.marker
		} else if marker == "" && i+1 < len(chunks) && chunks[i+1].paras[0].Style.List == c.paras[0].Style.List {
			marker = chunks[i+1].marker
		}
		if !c.changed {
			raw := d.pieces[c.first].raw
			// A moved ordered item takes the number of its new place.
			if i > 0 && chunks[i-1].last+1 != c.first && c.paras[0].Style.List == richtext.Numbers &&
				chunks[i-1].paras[0].Style.List == richtext.Numbers && orderedNext(marker) != "" {
				raw = strings.TrimRight(marker, " \t") + raw[len(strings.TrimRight(c.marker, " \t")):]
			}
			if c.marker != "" && raw != d.pieces[c.first].raw {
				marker = listMarker.FindString(raw)
			}
			b.WriteString(raw)
		} else {
			out := needlessBang.ReplaceAllString(writeParas(c.paras, marker), "!$1")
			b.WriteString(out)
			if m := listMarker.FindString(out); m != "" {
				marker = m
			}
		}
		if n := orderedNext(marker); n != "" {
			marker = n
		}
	}
	if len(chunks) > 0 {
		b.WriteString(d.tail)
		if d.tail == "" && len(d.pieces) == 0 {
			b.WriteByte('\n')
		}
	}
	out := b.String()
	if d.crlf {
		out = strings.ReplaceAll(out, "\n", "\r\n")
	}
	return out
}

func orderedNext(marker string) string {
	digits := strings.TrimRight(marker, ".) \t")
	n, err := strconv.Atoi(digits)
	if err != nil {
		return ""
	}
	return strconv.Itoa(n+1) + marker[len(digits):]
}

// writeParas writes paragraphs as Markdown, a list keeping the file's marker.
func writeParas(paras []richtext.Paragraph, marker string) string {
	var out []string
	for i := 0; i < len(paras); {
		source := paras[i].Style.CodeInfo == sourceInfo
		j := i + 1
		for j < len(paras) && (paras[j].Style.CodeInfo == sourceInfo) == source {
			j++
		}
		if source {
			var lines []string
			for _, p := range paras[i:j] {
				var line strings.Builder
				for _, r := range p.Runs {
					line.WriteString(r.Text)
				}
				lines = append(lines, line.String())
			}
			out = append(out, strings.Join(lines, "\n"))
		} else {
			out = append(out, remark(richtext.TextOf(paras[i:j]...).Markdown(), marker))
		}
		i = j
	}
	return strings.Trim(strings.Join(out, "\n\n"), "\n")
}

func remark(md, marker string) string {
	old := strings.TrimRight(marker, " \t")
	if old == "" {
		return md
	}
	ordered := orderedNext(old) != ""
	lines := strings.Split(md, "\n")
	for i, line := range lines {
		m := listMarker.FindStringSubmatch(line)
		if m == nil || (orderedNext(m[1]) != "") != ordered {
			continue
		}
		lines[i] = old + line[len(m[1]):]
		if ordered {
			old = strings.TrimRight(orderedNext(old), " ")
		}
	}
	return strings.Join(lines, "\n")
}
