package composer

import (
	"regexp"
	"strconv"
	"strings"

	"rove-native/internal/feature"
)

var (
	fenceRe    = regexp.MustCompile("(?m)^\\s*(```|~~~)")
	listItemRe = regexp.MustCompile(`^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?`)
)

func insideFence(value string, caret int) bool {
	runes := []rune(value)
	caret = max(0, min(caret, len(runes)))
	return len(fenceRe.FindAllString(string(runes[:caret]), -1))%2 == 1
}

func listNewline(value string, caret int) (from, to int, insert string, ok bool) {
	runes := []rune(value)
	if caret < 0 || caret > len(runes) || insideFence(value, caret) {
		return 0, 0, "", false
	}
	start := caret
	for start > 0 && runes[start-1] != '\n' {
		start--
	}
	end := caret
	for end < len(runes) && runes[end] != '\n' {
		end++
	}
	line := string(runes[start:end])
	m := listItemRe.FindStringSubmatch(line)
	if m == nil || caret-start < len([]rune(m[0])) {
		return 0, 0, "", false
	}
	if strings.TrimSpace(line) == strings.TrimSpace(m[0]) {
		return start, end, "", true
	}
	marker := m[2]
	if n, err := strconv.Atoi(m[3]); err == nil {
		marker = strconv.Itoa(n+1) + m[4]
	}
	box := ""
	if m[6] != "" {
		box = "[ ] "
	}
	return caret, caret, "\n" + m[1] + marker + m[5] + box, true
}

func shiftEnter(h feature.ComposerHandle) {
	caret := h.Caret()
	from, to, insert, ok := listNewline(h.Draft(), caret)
	if !ok {
		h.Insert("\n")
		return
	}
	h.Select(from, to)
	h.Insert(insert)
}
