package bots

import (
	"context"
	"strings"
)

func (m *Model) saveFileSync(ctx context.Context, taskID, name, text, expected string) (*string, error) {
	var reply struct {
		Conflict *string `json:"conflict"`
	}
	if err := m.do(ctx, "bots.fileSave", map[string]any{
		"taskId":   taskID,
		"file":     name,
		"text":     text,
		"expected": expected,
	}, &reply); err != nil {
		return nil, err
	}
	return reply.Conflict, nil
}

func conversationTitle(prompt string) string {
	const maxRunes = 48
	line := ""
	for _, l := range strings.Split(prompt, "\n") {
		if strings.TrimSpace(l) != "" {
			line = strings.TrimSpace(l)
			break
		}
	}
	runes := []rune(line)
	if len(runes) > maxRunes {
		return strings.TrimRight(string(runes[:maxRunes]), " ") + "…"
	}
	return line
}
