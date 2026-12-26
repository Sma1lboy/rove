package chat

import (
	"encoding/json"
	"sort"
	"strconv"
	"strings"

	"rove-native/internal/bridge"
)

type Tool struct {
	CallID  string
	Name    string
	Summary string
	Failed  bool
}

type RawEntry struct {
	Index int
	Role  string
	Text  string
	Tools []Tool
}

type Transcript struct {
	msgs   map[int]RawEntry
	failed map[string]bool
}

func NewTranscript() *Transcript {
	return &Transcript{msgs: map[int]RawEntry{}, failed: map[string]bool{}}
}

func (t *Transcript) Merge(messages []bridge.RawMessage, firstIndex int) {
	for i, msg := range messages {
		index := firstIndex + i
		if msg.Index != nil {
			index = *msg.Index
		}
		for _, b := range msg.Blocks {
			if b.Type == "tool_result" && b.CallID != "" && (b.IsError || b.Declined) {
				t.failed[b.CallID] = true
			} else if b.Type == "tool_result" && b.CallID != "" && !b.IsError && !b.Declined {
				delete(t.failed, b.CallID)
			}
		}
		entry, ok := convertMessage(msg, index)
		if !ok {
			continue
		}
		if entry.Role == "user" || entry.Role == "assistant" || entry.Role == "system" {
			t.msgs[index] = entry
		}
	}
}

func (t *Transcript) Entries() []RawEntry {
	indices := make([]int, 0, len(t.msgs))
	for i := range t.msgs {
		indices = append(indices, i)
	}
	sort.Ints(indices)
	out := make([]RawEntry, 0, len(indices))
	for _, i := range indices {
		e := t.msgs[i]
		if len(e.Tools) > 0 {
			tools := make([]Tool, len(e.Tools))
			copy(tools, e.Tools)
			for j := range tools {
				tools[j].Failed = t.failed[tools[j].CallID]
			}
			e.Tools = tools
		}
		out = append(out, e)
	}
	return out
}

func (t *Transcript) UserTexts() map[string]int {
	out := map[string]int{}
	for _, e := range t.msgs {
		if e.Role == "user" {
			out[normalizeText(e.Text)]++
		}
	}
	return out
}

func convertMessage(msg bridge.RawMessage, index int) (RawEntry, bool) {
	switch msg.Role {
	case "user", "assistant", "system":
	default:
		return RawEntry{}, false
	}
	var texts []string
	var tools []Tool
	for _, b := range msg.Blocks {
		switch b.Type {
		case "text":
			if s := strings.TrimSpace(b.Text); s != "" {
				texts = append(texts, s)
			}
		case "tool_call":
			name := b.Name
			if name == "" {
				name = "tool"
			}
			id := b.CallID
			if id == "" {
				id = "call-" + strconv.Itoa(index) + "-" + strconv.Itoa(len(tools))
			}
			tools = append(tools, Tool{CallID: id, Name: name, Summary: toolSummary(b.Input)})
		}
	}
	if len(texts) == 0 && len(tools) == 0 {
		return RawEntry{}, false
	}
	return RawEntry{Index: index, Role: msg.Role, Text: strings.Join(texts, "\n\n"), Tools: tools}, true
}

var summaryKeys = []string{"command", "cmd", "file_path", "path", "pattern", "query", "url", "description", "prompt"}

func toolSummary(input json.RawMessage) string {
	if len(input) == 0 {
		return ""
	}
	var v any
	if json.Unmarshal(input, &v) != nil {
		return ""
	}
	text := toolArgument(v)
	if text == "" {
		return ""
	}
	line := ""
	for _, l := range strings.Split(text, "\n") {
		if s := strings.TrimSpace(l); s != "" {
			line = s
			break
		}
	}
	line = strings.Join(strings.Fields(line), " ")
	runes := []rune(line)
	if len(runes) > 100 {
		return string(runes[:99]) + "…"
	}
	return line
}

func toolArgument(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case map[string]any:
		lower := map[string]any{}
		for k, val := range x {
			lower[strings.ToLower(k)] = val
		}
		for _, key := range summaryKeys {
			if val := stringValue(x[key]); val != "" {
				return val
			}
			if val := stringValue(lower[key]); val != "" {
				return val
			}
		}
		for _, val := range x {
			if s := stringValue(val); s != "" {
				return s
			}
		}
	}
	return ""
}

func stringValue(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case []any:
		parts := make([]string, 0, len(x))
		for _, item := range x {
			if s, ok := item.(string); ok {
				parts = append(parts, s)
			}
		}
		return strings.Join(parts, " ")
	}
	return ""
}

func normalizeText(s string) string {
	return strings.TrimSpace(s)
}
