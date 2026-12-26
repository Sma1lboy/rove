package chat

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"rove-native/internal/bridge"
)

type Tool struct {
	CallID   string
	Name     string
	Summary  string
	Input    json.RawMessage
	Output   string
	Failed   bool
	Declined bool
	Running  bool
	At       string
	EndedAt  string
}

type RawEntry struct {
	Index     int
	Role      string
	Ref       string
	Text      string
	Thought   string
	Timestamp string
	Tools     []Tool
}

type toolResult struct {
	Output   string
	Failed   bool
	Declined bool
	EndedAt  string
}

type Transcript struct {
	msgs      map[int]RawEntry
	results   map[string]toolResult
	thoughts  map[int]string
	lastIndex int
	hasLast   bool
}

func NewTranscript() *Transcript {
	return &Transcript{msgs: map[int]RawEntry{}, results: map[string]toolResult{}, thoughts: map[int]string{}}
}

func (t *Transcript) Merge(messages []bridge.RawMessage, firstIndex int) {
	for i, msg := range messages {
		index := firstIndex + i
		if msg.Index != nil {
			index = *msg.Index
		}
		if !t.hasLast || index > t.lastIndex {
			t.lastIndex = index
			t.hasLast = true
		}
		var thought []string
		for _, b := range msg.Blocks {
			if b.Type == "thinking" {
				if text := strings.TrimSpace(b.Text); text != "" {
					thought = append(thought, text)
				}
				continue
			}
			if b.Type != "tool_result" || b.CallID == "" {
				continue
			}
			result := toolResult{
				Output:   outputText(b.Output, b.Text),
				Failed:   b.IsError,
				Declined: b.Declined,
				EndedAt:  msg.Timestamp,
			}
			t.results[b.CallID] = result
		}
		if len(thought) > 0 {
			t.thoughts[index] = strings.Join(thought, "\n\n")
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
	raw := make([]RawEntry, 0, len(indices))
	for _, i := range indices {
		e := t.msgs[i]
		if len(e.Tools) > 0 {
			tools := make([]Tool, len(e.Tools))
			copy(tools, e.Tools)
			for j := range tools {
				result, ok := t.results[tools[j].CallID]
				if ok {
					tools[j].Output = result.Output
					tools[j].Failed = result.Failed
					tools[j].Declined = result.Declined
					tools[j].Running = false
					tools[j].EndedAt = result.EndedAt
				} else {
					tools[j].Running = t.hasLast && i == t.lastIndex
				}
			}
			e.Tools = tools
		}
		raw = append(raw, e)
	}
	out := make([]RawEntry, 0, len(raw))
	for _, e := range raw {
		if e.Role == "assistant" && strings.TrimSpace(e.Text) == "" && len(e.Tools) > 0 && len(out) > 0 && out[len(out)-1].Role == "assistant" {
			last := &out[len(out)-1]
			last.Tools = append(last.Tools, e.Tools...)
			continue
		}
		out = append(out, e)
	}
	if len(t.thoughts) > 0 && len(out) > 0 {
		keys := make([]int, 0, len(t.thoughts))
		for k := range t.thoughts {
			keys = append(keys, k)
		}
		sort.Ints(keys)
		for _, k := range keys {
			at := sort.Search(len(out), func(i int) bool { return out[i].Index >= k })
			if at >= len(out) {
				at = len(out) - 1
			}
			if out[at].Thought != "" {
				out[at].Thought += "\n\n" + t.thoughts[k]
			} else {
				out[at].Thought = t.thoughts[k]
			}
		}
	}
	return out
}

type userMessage struct {
	Index int
	Text  string
}

func (t *Transcript) UserMessagesAfter(after int) []userMessage {
	var out []userMessage
	for index, entry := range t.msgs {
		if entry.Role == "user" && index > after {
			out = append(out, userMessage{Index: index, Text: entry.Text})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Index < out[j].Index })
	return out
}

func (t *Transcript) MaxIndex() int {
	if !t.hasLast {
		return -1
	}
	return t.lastIndex
}

func convertMessage(msg bridge.RawMessage, index int) (RawEntry, bool) {
	switch msg.Role {
	case "user", "assistant", "system":
	default:
		return RawEntry{}, false
	}
	var texts []string
	var tools []Tool
	images := 0
	for _, b := range msg.Blocks {
		switch b.Type {
		case "text":
			if s := strings.TrimSpace(b.Text); s != "" {
				texts = append(texts, s)
			}
		case "image":
			if strings.TrimSpace(b.Path) != "" {
				texts = append(texts, fmt.Sprintf("images[%d]: %s", images, strings.TrimSpace(b.Path)))
				images++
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
			input := json.RawMessage(nil)
			if len(b.Input) > 0 {
				input = append(json.RawMessage(nil), b.Input...)
			}
			tools = append(tools, Tool{CallID: id, Name: name, Summary: toolSummary(b.Input), Input: input, At: msg.Timestamp})
		}
	}
	if len(texts) == 0 && len(tools) == 0 {
		return RawEntry{}, false
	}
	return RawEntry{Index: index, Role: msg.Role, Ref: msg.Ref, Text: strings.Join(texts, "\n\n"), Timestamp: msg.Timestamp, Tools: tools}, true
}

func outputText(raw json.RawMessage, fallback string) string {
	if len(raw) == 0 {
		return fallback
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return string(raw)
	}
	switch x := v.(type) {
	case string:
		return x
	case nil:
		return fallback
	case []any:
		parts := make([]string, 0, len(x))
		for _, part := range x {
			if obj, ok := part.(map[string]any); ok {
				if text, ok := obj["text"].(string); ok {
					parts = append(parts, text)
				}
			}
		}
		return strings.Join(parts, "\n")
	default:
		encoded, err := json.Marshal(x)
		if err != nil {
			return ""
		}
		return string(encoded)
	}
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
