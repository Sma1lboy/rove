package artifacts

import (
	"math"
	"strings"
)

var delimiters = []byte{',', '\t', ';', '|'}

func delimiterKey(d byte) string {
	switch d {
	case ',':
		return "comma"
	case '\t':
		return "tab"
	case ';':
		return "semicolon"
	case '|':
		return "pipe"
	}
	return "comma"
}

type table struct {
	text         string
	delimiter    byte
	starts       []int
	ends         []int
	rowAt        []int
	rows         int
	columns      int
	openQuoteRow int
	openQuoteCel int
}

func parseTable(text string, delimiter byte, maxRows int) *table {
	if maxRows < 0 {
		maxRows = int(^uint(0) >> 1)
	}
	t := &table{text: text, delimiter: delimiter, openQuoteRow: -1, openQuoteCel: -1}
	t.rowAt = append(t.rowAt, 0)
	at := 0
	for at < len(text) && len(t.rowAt) <= maxRows {
		first := len(t.starts)
		for {
			start := at
			if t.openQuoteRow < 0 && at < len(text) && text[at] == '"' {
				search := at + 1
				closeAt := -1
				for {
					idx := strings.IndexByte(text[search:], '"')
					if idx < 0 {
						break
					}
					closeAt = search + idx
					if closeAt+1 < len(text) && text[closeAt+1] == '"' {
						search = closeAt + 2
						continue
					}
					break
				}
				if closeAt < 0 {
					t.openQuoteRow = len(t.rowAt) - 1
					t.openQuoteCel = len(t.starts)
				} else {
					at = closeAt + 1
				}
			}
			var code byte
			for at < len(text) && text[at] != delimiter && text[at] != '\n' && text[at] != '\r' {
				at++
			}
			if at < len(text) {
				code = text[at]
			}
			t.starts = append(t.starts, start)
			t.ends = append(t.ends, at)
			if at >= len(text) || code != delimiter {
				break
			}
			at++
		}
		if at+1 < len(text) && text[at] == '\r' && text[at+1] == '\n' {
			at++
		}
		at++
		if n := len(t.starts) - first; n > t.columns {
			t.columns = n
		}
		t.rowAt = append(t.rowAt, len(t.starts))
	}
	t.rows = len(t.rowAt) - 1
	return t
}

func tableCellText(t *table, row, column int) string {
	cell := t.rowAt[row] + column
	if cell >= t.rowAt[row+1] || cell < 0 || cell >= len(t.starts) {
		return ""
	}
	raw := t.text[t.starts[cell]:t.ends[cell]]
	if len(raw) == 0 || raw[0] != '"' || (t.openQuoteRow >= 0 && cell >= t.openQuoteCel) {
		return raw
	}
	closeAt := -1
	for i := 1; i < len(raw); i++ {
		if raw[i] == '"' {
			if i+1 < len(raw) && raw[i+1] == '"' {
				i++
				continue
			}
			closeAt = i
			break
		}
	}
	if closeAt < 0 {
		return raw
	}
	return strings.ReplaceAll(raw[1:closeAt], `""`, `"`) + raw[closeAt+1:]
}

func tableCellsIn(t *table, row int) int {
	if row < 0 || row+1 >= len(t.rowAt) {
		return 0
	}
	return t.rowAt[row+1] - t.rowAt[row]
}

func guessDelimiter(path, text string) byte {
	if strings.HasSuffix(strings.ToLower(path), ".tsv") {
		return '\t'
	}
	sample := text
	if len(sample) > 64*1024 {
		sample = sample[:64*1024]
	}
	bestDelim := byte(',')
	bestShare := -1.0
	bestCols := 0
	for _, d := range delimiters {
		tb := parseTable(sample, d, 50)
		cut := 0
		if len(sample) < len(text) && tb.rows < 50 {
			cut = 1
		}
		widths := map[int]int{}
		counted := 0
		limit := tb.rows - cut
		if limit < 0 {
			limit = 0
		}
		for row := range limit {
			width := tableCellsIn(tb, row)
			if width == 1 && strings.TrimSpace(tableCellText(tb, row, 0)) == "" {
				continue
			}
			counted++
			if width > 1 {
				widths[width]++
			}
		}
		if counted == 0 {
			continue
		}
		for columns, rows := range widths {
			share := float64(rows) / float64(counted)
			if share > bestShare || (share == bestShare && columns > bestCols) {
				bestShare = share
				bestCols = columns
				bestDelim = d
			}
		}
	}
	return bestDelim
}

const (
	colPadPx       = 22
	colMinPx       = 56
	colMaxPx       = 340
	colHeadExtra   = 18
	colSampleRows  = 200
	colSampleCells = 40000
)

type tableColumns struct {
	names   []string
	lefts   []float32
	total   float32
	numeric []bool
	charPx  float32
}

func tableTextPx(text string, charPx float32) float32 {
	chars := float32(0)
	count := 0
	for _, r := range text {
		if count >= 60 {
			break
		}
		count++
		if r > 0x2e7f {
			chars += 1.7
		} else {
			chars++
		}
	}
	return float32(math.Ceil(float64(chars*charPx))) + colPadPx
}

func tableColumnsFor(tb *table, header bool, unnamed func(int) string, charPx float32) *tableColumns {
	first := 0
	if header {
		first = 1
	}
	limit := tb.rows
	if first+colSampleRows < limit {
		limit = first + colSampleRows
	}
	cols := tb.columns
	if cols < 1 {
		cols = 1
	}
	if extra := first + (colSampleCells+cols-1)/cols; extra < limit {
		limit = extra
	}
	out := &tableColumns{lefts: []float32{0}, charPx: charPx}
	for col := range tb.columns {
		name := unnamed(col + 1)
		if header && tb.rows > 0 {
			if head := strings.TrimSpace(tableCellText(tb, 0, col)); head != "" {
				name = head
			}
		}
		width := tableTextPx(name, charPx) + colHeadExtra
		filled, numbers := 0, 0
		for row := first; row < limit; row++ {
			text := tableCellText(tb, row, col)
			if w := tableTextPx(text, charPx); w > width {
				width = w
			}
			if strings.TrimSpace(text) == "" {
				continue
			}
			filled++
			if _, ok := numberIn(text); ok {
				numbers++
			}
		}
		out.names = append(out.names, name)
		out.numeric = append(out.numeric, filled > 0 && float64(numbers)/float64(filled) > 0.9)
		if width < colMinPx {
			width = colMinPx
		}
		if width > colMaxPx {
			width = colMaxPx
		}
		out.lefts = append(out.lefts, out.lefts[col]+float32(math.Round(float64(width))))
	}
	if len(out.lefts) > 0 {
		out.total = out.lefts[len(out.lefts)-1]
	}
	return out
}
