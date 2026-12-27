package chat

import (
	"strconv"
	"strings"
	"unicode"
)

type scrStyle struct {
	bold, dim bool
	fg, bg    string
}

type scrCell struct {
	text  string
	style scrStyle
	skip  bool // the second half of a wide character
}

type scrGrid struct {
	cells      [][]scrCell
	cols, x, y int
	style      scrStyle
}

// scrRows replays a terminal snapshot (cursor home, rows, SGR) into the
// styled rows the parsers read; the web reads the same from xterm's buffer.
func scrRows(snapshot []byte, cols, rows int) []scrRow {
	g := &scrGrid{cols: cols, cells: make([][]scrCell, rows)}
	for i := range g.cells {
		g.cells[i] = make([]scrCell, cols)
	}
	text := []rune(string(snapshot))
	for i := 0; i < len(text); i++ {
		switch r := text[i]; r {
		case '\x1b':
			i = g.escape(text, i)
		case '\r':
			g.x = 0
		case '\n':
			g.down()
		default:
			g.put(r)
		}
	}
	out := make([]scrRow, rows)
	for y, line := range g.cells {
		var row scrRow
		var last scrStyle
		for _, c := range line {
			if c.skip {
				continue
			}
			t := c.text
			if t == "" {
				t = " "
			}
			if n := len(row); n > 0 && last == c.style {
				row[n-1].Text += t
			} else {
				row = append(row, scrRun{Text: t, Bold: c.style.bold, Dim: c.style.dim, FG: c.style.fg, BG: c.style.bg})
			}
			last = c.style
		}
		out[y] = row
	}
	return out
}

func (g *scrGrid) down() {
	if g.y < len(g.cells)-1 {
		g.y++
		return
	}
	copy(g.cells, g.cells[1:])
	g.cells[len(g.cells)-1] = make([]scrCell, g.cols)
}

func scrWidth(r rune) int {
	switch {
	case unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf):
		return 0
	case r >= 0x1100 && r <= 0x115f, r >= 0x2e80 && r <= 0xa4cf, r >= 0xac00 && r <= 0xd7a3,
		r >= 0xf900 && r <= 0xfaff, r >= 0xfe30 && r <= 0xfe4f, r >= 0xff00 && r <= 0xff60,
		r >= 0xffe0 && r <= 0xffe6, r >= 0x1f300 && r <= 0x1faff, r >= 0x20000 && r <= 0x3fffd:
		return 2
	}
	return 1
}

func (g *scrGrid) put(r rune) {
	w := scrWidth(r)
	if w == 0 || len(g.cells) == 0 {
		if g.x > 0 && len(g.cells) > 0 {
			g.cells[g.y][g.x-1].text += string(r)
		}
		return
	}
	if g.x+w > g.cols {
		g.x = 0
		g.down()
	}
	if g.x+w > g.cols {
		return
	}
	g.cells[g.y][g.x] = scrCell{text: string(r), style: g.style}
	if w == 2 {
		g.cells[g.y][g.x+1] = scrCell{style: g.style, skip: true}
	}
	g.x += w
}

// escape consumes the sequence at text[i] and returns its last index.
func (g *scrGrid) escape(text []rune, i int) int {
	if i+1 >= len(text) {
		return i
	}
	switch text[i+1] {
	case '[':
		j := i + 2
		for j < len(text) && (text[j] < 0x40 || text[j] > 0x7e) {
			j++
		}
		if j >= len(text) {
			return j
		}
		params := string(text[i+2 : j])
		if params != "" && strings.ContainsRune("?<>=", rune(params[0])) {
			return j
		}
		switch text[j] {
		case 'm':
			g.sgr(params)
		case 'H':
			row, col, _ := strings.Cut(params, ";")
			y, _ := strconv.Atoi(row)
			x, _ := strconv.Atoi(col)
			g.y = max(0, min(y-1, len(g.cells)-1))
			g.x = max(0, min(x-1, g.cols-1))
		}
		return j
	case ']', 'P', '_', '^':
		for j := i + 2; j < len(text); j++ {
			if text[j] == '\a' {
				return j
			}
			if text[j] == '\x1b' && j+1 < len(text) && text[j+1] == '\\' {
				return j + 1
			}
		}
		return len(text)
	case '(', ')', '*', '+', '#', '%', ' ':
		return i + 2
	}
	return i + 1
}

func (g *scrGrid) sgr(params string) {
	list := strings.Split(params, ";")
	for i := 0; i < len(list); i++ {
		sub := strings.Split(list[i], ":")
		n, _ := strconv.Atoi(sub[0])
		switch {
		case n == 0:
			g.style = scrStyle{}
		case n == 1:
			g.style.bold = true
		case n == 2:
			g.style.dim = true
		case n == 22:
			g.style.bold, g.style.dim = false, false
		case n >= 30 && n <= 37:
			g.style.fg = "p" + strconv.Itoa(n-30)
		case n >= 90 && n <= 97:
			g.style.fg = "p" + strconv.Itoa(n-82)
		case n >= 40 && n <= 47:
			g.style.bg = "p" + strconv.Itoa(n-40)
		case n >= 100 && n <= 107:
			g.style.bg = "p" + strconv.Itoa(n-92)
		case n == 39:
			g.style.fg = ""
		case n == 49:
			g.style.bg = ""
		case n == 38 || n == 48 || n == 58:
			if len(sub) == 1 {
				take := 2
				if i+1 < len(list) && list[i+1] == "2" {
					take = 4
				}
				end := min(i+1+take, len(list))
				sub = append(sub, list[i+1:end]...)
				i = end - 1
			}
			color := scrColor(sub[1:])
			if n == 38 {
				g.style.fg = color
			} else if n == 48 {
				g.style.bg = color
			}
		}
	}
}

func scrColor(sub []string) string {
	if len(sub) >= 2 && sub[0] == "5" {
		return "p" + sub[1]
	}
	if len(sub) >= 4 && sub[0] == "2" {
		v := 0
		for _, part := range sub[len(sub)-3:] {
			n, _ := strconv.Atoi(part)
			v = v<<8 | n&255
		}
		hex := "000000" + strconv.FormatInt(int64(v), 16)
		return "#" + hex[len(hex)-6:]
	}
	return ""
}
