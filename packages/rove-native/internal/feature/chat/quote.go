package chat

import (
	"strings"
)

func (m *Model) QuoteEntry(key string) {
	e := m.entryByKey(key)
	if e == nil {
		return
	}
	quote := replyQuote(e.Text.Peek())
	if quote == "" {
		return
	}
	s := m.current()
	if s == nil {
		return
	}
	live := m.Draft.Peek()
	if s.id != m.taskID {
		live = s.draft
	}
	typed := strings.TrimRight(live, "\n ")
	if typed == "" {
		m.SetDraft(quote)
	} else {
		m.SetDraft(typed + "\n\n" + quote)
	}
	m.focusInput()
}

func (m *Model) entryByKey(key string) *Entry {
	for _, e := range m.Entries.Peek() {
		if e.Key == key {
			return e
		}
	}
	return nil
}

func replyQuote(text string) string {
	lines := strings.Split(text, "\n")
	for len(lines) > 0 && strings.TrimRight(lines[0], " \t\r") == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && strings.TrimRight(lines[len(lines)-1], " \t\r") == "" {
		lines = lines[:len(lines)-1]
	}
	if len(lines) == 0 {
		return ""
	}
	quoted := make([]string, len(lines))
	for i, line := range lines {
		line = strings.TrimRight(line, " \t\r")
		if line == "" {
			quoted[i] = ">"
		} else {
			quoted[i] = "> " + line
		}
	}
	return strings.Join(quoted, "\n") + "\n\n"
}

func firstLine(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if trimmed := strings.TrimSpace(line); trimmed != "" {
			return trimmed
		}
	}
	return strings.TrimSpace(text)
}
