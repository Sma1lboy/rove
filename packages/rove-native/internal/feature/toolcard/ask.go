package toolcard

import (
	"encoding/json"
	"regexp"
	"strings"
)

type askOption struct {
	Label  string
	Detail string
}

type askQuestion struct {
	Question string
	Header   string
	Options  []askOption
	Multi    bool
}

type askOutcome int

const (
	askOpen askOutcome = iota
	askSaid
	askHeld
	askSkipped
	askApprovalHeld
)

var (
	quotedAnswer = regexp.MustCompile(`"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"`)
	askNotes     = []struct {
		kind askOutcome
		text string
	}{
		{askSaid, "replied in their own words instead of picking an option"},
		{askApprovalHeld, "has not decided yet and sent a message instead"},
		{askHeld, "has not answered yet and sent a message instead"},
		{askSkipped, "The user dismissed the question"},
	}
)

func parseQuestions(m map[string]any) []askQuestion {
	raw, ok := m["questions"]
	if !ok {
		return nil
	}
	list, ok := raw.([]any)
	if !ok {
		return nil
	}
	out := make([]askQuestion, 0, len(list))
	for _, item := range list {
		obj, ok := item.(map[string]any)
		if !ok {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, askQuestion{Question: s})
			}
			continue
		}
		lower := make(map[string]any, len(obj))
		for k, v := range obj {
			lower[strings.ToLower(k)] = v
		}
		q := askQuestion{
			Question: str(lower, "question", "text", "prompt"),
			Header:   str(lower, "header", "title", "label"),
			Multi:    boolean(lower, "multiselect", "multi_select", "multiple"),
		}
		if opts, ok := lower["options"].([]any); ok {
			for _, opt := range opts {
				switch x := opt.(type) {
				case string:
					if strings.TrimSpace(x) != "" {
						q.Options = append(q.Options, askOption{Label: x})
					}
				case map[string]any:
					o := make(map[string]any, len(x))
					for k, v := range x {
						o[strings.ToLower(k)] = v
					}
					label := str(o, "label", "title", "text", "value")
					if label != "" {
						q.Options = append(q.Options, askOption{Label: label, Detail: str(o, "description", "detail")})
					}
				}
			}
		}
		if q.Question != "" || q.Header != "" {
			out = append(out, q)
		}
	}
	return out
}

func askedAnswers(output string) map[string]string {
	answers := map[string]string{}
	for _, m := range quotedAnswer.FindAllStringSubmatch(output, -1) {
		answers[unescapeJSON(m[1])] = unescapeJSON(m[2])
	}
	if i := strings.Index(output, "Already answered:\n"); i >= 0 {
		for _, line := range strings.Split(output[i+len("Already answered:\n"):], "\n") {
			if !strings.HasPrefix(line, "- ") {
				continue
			}
			body := strings.TrimPrefix(line, "- ")
			at := strings.LastIndex(body, " → ")
			if at <= 0 {
				continue
			}
			answers[body[:at]] = body[at+len(" → "):]
		}
	}
	return answers
}

func unescapeJSON(s string) string {
	var out string
	if json.Unmarshal([]byte(`"`+s+`"`), &out) == nil {
		return out
	}
	return s
}

func askOutcomeOf(output string) askOutcome {
	for _, note := range askNotes {
		if strings.Contains(output, note.text) {
			return note.kind
		}
	}
	return askOpen
}
