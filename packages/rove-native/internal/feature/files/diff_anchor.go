package files

import (
	"slices"
	"strings"
	"unicode"

	"github.com/egoist/mygo/ui/editor"
)

const (
	maxQuoteRows  = 40
	maxQuoteWidth = 160
	tellingChars  = 6
)

type notePlace struct {
	start, line int
	code        string
	before      *string
	alone       bool
	firstLine   int
}

func displayLine(g gutterRow) int {
	if g.kind == '-' {
		return g.oldLine
	}
	return g.newLine
}

func clipLine(s string) string {
	if r := []rune(s); len(r) > maxQuoteWidth {
		return string(r[:maxQuoteWidth])
	}
	return s
}

func encodeRow(g gutterRow) string { return string(rune(g.kind)) + clipLine(g.text) }

func presentLine(s string) string {
	if s == "" || s[0] == '-' {
		return s
	}
	return " " + s[1:]
}

func presentRows(rows []gutterRow) []string {
	out := make([]string, len(rows))
	for i, g := range rows {
		out[i] = presentLine(encodeRow(g))
	}
	return out
}

func matchesAt(quoted, lines []string) []int {
	var found []int
	for k := 0; k+len(quoted) <= len(lines); k++ {
		if slices.Equal(quoted, lines[k:k+len(quoted)]) {
			found = append(found, k)
		}
	}
	return found
}

func tellingLen(code string) int {
	n := 0
	for _, line := range strings.Split(code, "\n") {
		if line != "" && (line[0] == '+' || line[0] == '-') {
			line = line[1:]
		}
		for _, r := range line {
			if !unicode.IsSpace(r) {
				n++
			}
		}
	}
	return n
}

// locate finds the rows a note or draft sits on, as rove-web's locate does.
func (b *docBlock) locate(p notePlace) (first, last int, ok bool) {
	start := p.start
	if start == 0 {
		start = p.line
	}
	rows := b.gutter
	if p.code == "" {
		first = -1
		for i, g := range rows {
			if n := displayLine(g); n >= start && n <= p.line {
				if first < 0 {
					first = i
				}
				last = i
			}
		}
		return first, last, first >= 0
	}
	lines := presentRows(rows)
	quoted := strings.Split(p.code, "\n")
	for i := range quoted {
		quoted[i] = presentLine(quoted[i])
	}
	was := p.firstLine
	if was == 0 {
		was = start
	}
	lineAt := func(k int) int { return displayLine(rows[k]) }
	follows := func(k int) bool {
		if p.before == nil {
			return true
		}
		prev := ""
		if k > 0 {
			prev = lines[k-1]
		}
		return *p.before == prev
	}
	found := matchesAt(quoted, lines)
	at := -1
	for _, k := range found {
		if lineAt(k) == was && (follows(k) || p.alone && len(found) == 1) {
			at = k
			break
		}
	}
	if at < 0 {
		var beside []int
		if p.before != nil {
			for _, k := range found {
				if follows(k) {
					beside = append(beside, k)
				}
			}
		}
		telling := (p.before == nil || p.alone) && tellingLen(p.code) >= tellingChars
		switch {
		case len(beside) == 1:
			at = beside[0]
		case len(found) == 1 && telling:
			at = found[0]
		default:
			return 0, 0, false
		}
	}
	end := at + len(quoted) - 1
	if len(quoted) >= maxQuoteRows {
		for j := end + 1; j < len(rows); j++ {
			if lineAt(j) == p.line+lineAt(at)-was {
				end = j
				break
			}
		}
	}
	return at, end, true
}

func (b *docBlock) anchorOf(first, last int) notePlace {
	var quoted []string
	for i := first; i <= last && i < len(b.gutter) && len(quoted) < maxQuoteRows; i++ {
		quoted = append(quoted, encodeRow(b.gutter[i]))
	}
	lines := presentRows(b.gutter)
	present := make([]string, len(quoted))
	for i := range quoted {
		present[i] = presentLine(quoted[i])
	}
	before := ""
	if first > 0 {
		before = lines[first-1]
	}
	return notePlace{
		code:      strings.Join(quoted, "\n"),
		before:    &before,
		alone:     len(matchesAt(present, lines)) == 1,
		firstLine: displayLine(b.gutter[first]),
	}
}

// placeNow moves a draft's line numbers to where its quoted lines are now.
func placeNow(p notePlace, b *docBlock) notePlace {
	start := p.start
	if start == 0 {
		start = p.line
	}
	moved := 0
	if b != nil && p.code != "" {
		if first, _, ok := b.locate(p); ok {
			was := p.firstLine
			if was == 0 {
				was = start
			}
			moved = displayLine(b.gutter[first]) - was
		}
	}
	out := notePlace{line: p.line + moved, code: p.code}
	if start != p.line {
		out.start = start + moved
	}
	return out
}

func (b *docBlock) rowAnchor(i int) (editor.DiffSide, int) {
	g := b.gutter[i]
	if g.kind == '-' {
		return editor.DiffOld, g.oldIdx
	}
	return editor.DiffNew, g.newIdx
}

type noteFateKind int

const (
	fateUnknown noteFateKind = iota
	fateSame
	fateChanged
)

func noteFateOf(code, fileText string) noteFateKind {
	var quoted []string
	meaningful := false
	for _, line := range strings.Split(strings.ReplaceAll(code, "\r\n", "\n"), "\n") {
		if line == "" || line[0] == '-' {
			continue
		}
		quoted = append(quoted, line[1:])
		meaningful = meaningful || strings.TrimSpace(line[1:]) != ""
	}
	if !meaningful {
		return fateUnknown
	}
	lines := strings.Split(strings.ReplaceAll(fileText, "\r\n", "\n"), "\n")
	for i := range lines {
		lines[i] = clipLine(lines[i])
	}
	if n := len(matchesAt(quoted, lines)); n > 0 {
		if n == 1 {
			return fateSame
		}
		return fateUnknown
	}
	next := 0
	for _, line := range lines {
		if next < len(quoted) && line == quoted[next] {
			next++
		}
	}
	if next == len(quoted) {
		return fateUnknown
	}
	return fateChanged
}
