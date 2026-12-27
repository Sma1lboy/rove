package chat

import (
	"strings"
	"unicode"
)

func scrLetters(text string) string {
	return strings.ToLower(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return r
		}
		return -1
	}, text))
}

func scrInlineText(inline []scrInline) string {
	var b strings.Builder
	for _, piece := range inline {
		b.WriteString(piece.Text)
	}
	return b.String()
}

func scrBlockKey(block scrBlock) string {
	if block.Kind != "user" && block.Kind != "text" {
		return ""
	}
	for _, part := range block.Parts {
		if part.Kind == "para" || part.Kind == "item" {
			return scrSlice(scrLetters(scrInlineText(part.Inline)), 0, 40)
		}
	}
	return ""
}

// scrSaved is the saved entry a block on screen repeats.
func scrSaved(entries []*Entry, block scrBlock) *Entry {
	key := scrBlockKey(block)
	if key == "" {
		return nil
	}
	role := "assistant"
	if block.Kind == "user" {
		role = "user"
	}
	long := len([]rune(key)) >= 8
	back := 8
	if long {
		back = 40
	}
	for i := len(entries) - 1; i >= max(0, len(entries)-back); i-- {
		e := entries[i]
		if e.Role != role {
			continue
		}
		if text := scrLetters(e.Text.Peek()); (long && strings.Contains(text, key)) || (!long && text == key) {
			return e
		}
	}
	return nil
}

func scrWhole(b scrBlock) bool { return b.Kind == "user" || (b.Kind == "text" && !b.Partial) }

// scrTail splits screen and transcript: entries from index from on are drawn
// by the screen's blocks; from is -1 when none are.
func scrTail(entries []*Entry, blocks []scrBlock, appendOnly bool) (from int, tail []scrBlock) {
	saved := entries
	if appendOnly {
		for i := len(entries) - 1; i >= 0; i-- {
			if entries[i].Role == "user" {
				saved = entries[i+1:]
				break
			}
		}
	}
	for i, block := range blocks {
		if !scrWhole(block) {
			continue
		}
		if same := scrSaved(saved, block); same != nil {
			if appendOnly {
				return -1, nil
			}
			return same.Index, blocks[i:]
		}
	}
	for i, block := range blocks {
		if scrWhole(block) {
			return -1, blocks[i:]
		}
	}
	if n := len(blocks); n > 0 && blocks[n-1].Kind == "tool" && blocks[n-1].State == "running" {
		return -1, blocks[n-1:]
	}
	return -1, nil
}
