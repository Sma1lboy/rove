package editorui

import (
	"slices"

	"github.com/egoist/mygo/ui/richtext"
)

// textIndex maps runes to paragraphs. richtext.Text takes rune offsets
// everywhere, while menus and layout speak of paragraph numbers.
type textIndex struct {
	text   richtext.Text
	runes  []rune
	starts []int
}

func (v *RichView) index() *textIndex {
	t := v.RT.Text()
	if v.cache.starts == nil || !t.Same(v.cache.text) {
		rs := []rune(t.String())
		starts := []int{0}
		for i, r := range rs {
			if r == '\n' {
				starts = append(starts, i+1)
			}
		}
		v.cache = textIndex{text: t, runes: rs, starts: starts}
	}
	return &v.cache
}

// runes is the text's runes, shared: callers do not write them.
func (v *RichView) runes() []rune { return v.index().runes }

// paraOf is the paragraph holding rune at.
func (v *RichView) paraOf(at int) int {
	p, found := slices.BinarySearch(v.index().starts, at)
	if !found {
		p--
	}
	return max(p, 0)
}

// paraRange is where paragraph p starts and ends, before its newline.
func (v *RichView) paraRange(p int) (start, end int) {
	ix := v.index()
	p = max(0, min(p, len(ix.starts)-1))
	end = len(ix.runes)
	if p+1 < len(ix.starts) {
		end = ix.starts[p+1] - 1
	}
	return ix.starts[p], end
}

func (v *RichView) paraStyle(p int) richtext.ParagraphStyle {
	start, _ := v.paraRange(p)
	return v.RT.Text().ParagraphStyleAt(start)
}
