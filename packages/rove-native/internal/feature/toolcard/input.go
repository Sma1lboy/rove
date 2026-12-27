package toolcard

import (
	"encoding/json"
	"strings"

	"rove-native/internal/toolbrief"
)

type editLine struct {
	add  bool
	text string
}

func editLines(input json.RawMessage) []editLine {
	fields := toolbrief.Fields(input)
	side := func(keys ...string) (string, bool) {
		for _, k := range keys {
			if v, ok := fields[k].(string); ok {
				return v, true
			}
		}
		return "", false
	}
	before, ok1 := side("old_string", "oldtext", "old_str", "old")
	after, ok2 := side("new_string", "newtext", "new_str", "new")
	if !ok1 || !ok2 {
		return nil
	}
	var out []editLine
	for _, l := range strings.Split(before, "\n") {
		out = append(out, editLine{false, l})
	}
	for _, l := range strings.Split(after, "\n") {
		out = append(out, editLine{true, l})
	}
	return out
}
