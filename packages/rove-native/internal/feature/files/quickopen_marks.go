package files

import (
	"strings"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

func fileMatches(path, query string) []bool {
	text := []rune(path)
	lower := make([]rune, len(text))
	for i, r := range text {
		lower[i] = unicode.ToLower(r)
	}
	base := 0
	for i, r := range lower {
		if r == '/' {
			base = i + 1
		}
	}
	marked := make([]bool, len(text))
	for _, word := range strings.Fields(strings.ToLower(query)) {
		w := []rune(word)
		at := runeIndex(lower, w, base)
		if at < 0 {
			at = runeIndex(lower, w, 0)
		}
		if at >= 0 {
			for i := range w {
				marked[at+i] = true
			}
			continue
		}
		cells := subsequence(w, lower, base)
		if cells == nil {
			cells = subsequence(w, lower, 0)
		}
		for _, c := range cells {
			marked[c] = true
		}
	}
	return marked
}

func runeIndex(text, word []rune, from int) int {
	for i := from; i+len(word) <= len(text); i++ {
		if string(text[i:i+len(word)]) == string(word) {
			return i
		}
	}
	return -1
}

func subsequence(word, text []rune, from int) []int {
	var at []int
	next := from
	for _, r := range word {
		for next < len(text) && text[next] != r {
			next++
		}
		if next == len(text) {
			return nil
		}
		at = append(at, next)
		next++
	}
	return at
}

func markedSpans(app *state.App, text []rune, marked []bool) []ui.Span {
	p := app.Palette.Get()
	mark := s.TextColor(p.Accent)
	var out []ui.Span
	for i := 0; i < len(text); {
		j := i + 1
		for j < len(text) && marked[j] == marked[i] {
			j++
		}
		span := ui.Span{Text: string(text[i:j])}
		if marked[i] {
			span.Style = mark
		}
		out = append(out, span)
		i = j
	}
	return out
}
