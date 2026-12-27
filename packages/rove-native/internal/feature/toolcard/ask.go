package toolcard

import (
	"regexp"
	"strings"
)

var (
	quotedAnswer = regexp.MustCompile(`"(?:[^"\\]|\\.)*"="((?:[^"\\]|\\.)*)"`)
	askNotes     = []struct{ kind, text string }{
		{"said", "replied in their own words instead of picking an option"},
		{"held", "has not answered yet and sent a message instead"},
		{"approvalHeld", "has not decided yet and sent a message instead"},
		{"skipped", "The user dismissed the question"},
	}
)

func askedAnswers(output string) []string {
	var out []string
	for _, m := range quotedAnswer.FindAllStringSubmatch(output, -1) {
		out = append(out, m[1])
	}
	return out
}

// askLeft is how a question was left when no option was picked.
func askLeft(output string) (kind string, picked map[string]string, kept []string) {
	for _, note := range askNotes {
		if strings.Contains(output, note.text) {
			kind = note.kind
			break
		}
	}
	if kind == "" {
		return "", nil, nil
	}
	picked = map[string]string{}
	_, given, _ := strings.Cut(output, "\nAlready answered:\n")
	for _, line := range strings.Split(given, "\n") {
		if at := strings.LastIndex(line, " → "); strings.HasPrefix(line, "- ") && at > 2 {
			picked[line[2:at]] = line[at+len(" → "):]
			kept = append(kept, line[at+len(" → "):])
		}
	}
	return kind, picked, kept
}
