package artifacts

import (
	"regexp"
	"strconv"
	"strings"
)

// ansiColor is one of the 16 named colors (n) or a true color (rgb).
type ansiColor struct {
	set, rgb bool
	n        int
	r, g, b  uint8
}

type ansiLook struct {
	ink, fill               ansiColor
	bold, italic, underline bool
}

type ansiPiece struct {
	text string
	ansiLook
}

var ansiRe = regexp.MustCompile("\x1b(?:\\[([0-9;:]*)([@-~])|\\][^\x07\x1b]*(?:\x07|\x1b\\\\)|[@-Z\\\\^_])")

func ansiWide(codes []int, at int) (ansiColor, int) {
	get := func(i int) int {
		if i < len(codes) {
			return codes[i]
		}
		return 0
	}
	n := get(at + 2)
	rgb := func(r, g, b int) ansiColor {
		return ansiColor{set: true, rgb: true, r: uint8(r), g: uint8(g), b: uint8(b)}
	}
	if get(at+1) == 2 {
		return rgb(n, get(at+3), get(at+4)), 4
	}
	if get(at+1) != 5 {
		return ansiColor{}, 1
	}
	switch {
	case n < 16:
		return ansiColor{set: true, n: n}, 2
	case n > 231:
		grey := 8 + (n-232)*10
		return rgb(grey, grey, grey), 2
	}
	step := func(v int) int {
		if v == 0 {
			return 0
		}
		return 55 + v*40
	}
	cube := n - 16
	return rgb(step(cube/36), step(cube/6%6), step(cube%6)), 2
}

func ansiRestyle(look ansiLook, params string) ansiLook {
	var codes []int
	for _, p := range strings.FieldsFunc(params+";", func(r rune) bool { return r == ';' || r == ':' }) {
		n, _ := strconv.Atoi(p)
		codes = append(codes, n)
	}
	if len(codes) == 0 {
		return ansiLook{}
	}
	for i := 0; i < len(codes); i++ {
		code := codes[i]
		tens := code / 10
		bright := 0
		if tens == 9 || tens == 10 {
			bright = 8
		}
		switch {
		case code == 0:
			look = ansiLook{}
		case code == 1:
			look.bold = true
		case code == 3:
			look.italic = true
		case code == 4:
			look.underline = true
		case code == 22:
			look.bold = false
		case code == 23:
			look.italic = false
		case code == 24:
			look.underline = false
		case code == 39:
			look.ink = ansiColor{}
		case code == 49:
			look.fill = ansiColor{}
		case code == 38 || code == 48:
			colour, used := ansiWide(codes, i)
			if code == 38 {
				look.ink = colour
			} else {
				look.fill = colour
			}
			i += used
		case (tens == 3 || tens == 9) && code%10 < 8:
			look.ink = ansiColor{set: true, n: code%10 + bright}
		case (tens == 4 || tens == 10) && code%10 < 8:
			look.fill = ansiColor{set: true, n: code%10 + bright}
		}
	}
	return look
}

func ansiPieces(text string) []ansiPiece {
	var pieces []ansiPiece
	var look ansiLook
	from := 0
	for _, m := range ansiRe.FindAllStringSubmatchIndex(text, -1) {
		if m[0] > from {
			pieces = append(pieces, ansiPiece{text[from:m[0]], look})
		}
		if m[4] >= 0 && text[m[4]:m[5]] == "m" {
			look = ansiRestyle(look, text[m[2]:m[3]])
		}
		from = m[1]
	}
	if from < len(text) {
		pieces = append(pieces, ansiPiece{text[from:], look})
	}
	return pieces
}
