// Package toolbrief puts a tool call into the words rove-web uses for it.
package toolbrief

import (
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

const (
	summaryChars = 100
	fullChars    = 4000
	pathChars    = 48
)

var (
	summaryKeys = []string{"command", "cmd", "file_path", "path", "pattern", "query", "url", "description", "prompt"}
	cdPrefix    = regexp.MustCompile(`^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*`)
	envPrefix   = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=\S*\s+`)
	heredocRe   = regexp.MustCompile(`\s*<<-?\s*['"]?\w+['"]?`)
	pathRe      = regexp.MustCompile(`(?:~|\.{0,2})?/[^\s"'|;&<>()]+`)
	execCall    = regexp.MustCompile(`\btools\.(\w+)\(`)
	execCmd     = regexp.MustCompile("\\btools\\.\\w+\\(\\{[^\"'`{}]*?\\bcmd\\s*:\\s*(\"(?:[^\"\\\\]|\\\\[\\s\\S])*\"|'(?:[^'\\\\]|\\\\[\\s\\S])*'|`(?:[^`\\\\]|\\\\[\\s\\S])*`)")
	escaped     = regexp.MustCompile(`\\([\s\S])`)
)

func cut(line string, max int) string {
	if r := []rune(line); len(r) > max {
		return string(r[:max-1]) + "…"
	}
	return line
}

// Clip is the first non-blank line, cut to a row's length.
func Clip(text string) string {
	for _, l := range strings.Split(text, "\n") {
		if t := strings.TrimSpace(l); t != "" {
			return cut(t, summaryChars)
		}
	}
	return ""
}

// Path keeps the last three parts of a long path.
func Path(path string) string {
	if len([]rune(path)) <= pathChars {
		return path
	}
	parts := slices.DeleteFunc(strings.Split(path, "/"), func(p string) bool { return p == "" })
	if len(parts) > 3 {
		return "…/" + strings.Join(parts[len(parts)-3:], "/")
	}
	return path
}

// Command is a shell command without its cd and variable preamble.
func Command(command string) string {
	lines := strings.Split(command, "\n")
	line := ""
	for _, l := range lines {
		if line = strings.TrimSpace(l); line != "" {
			break
		}
	}
	for prev := ""; prev != line; {
		prev = line
		line = envPrefix.ReplaceAllString(cdPrefix.ReplaceAllString(line, ""), "")
	}
	if at := heredocRe.FindStringIndex(line); at != nil {
		line = line[:at[0]]
		if rest := len(lines) - 2; rest > 0 {
			line += " (" + strconv.Itoa(rest) + " lines)"
		}
	}
	return cut(pathRe.ReplaceAllStringFunc(line, Path), summaryChars)
}

// ExecScript returns the shell commands inside a codex exec script.
func ExecScript(code string) (string, bool) {
	if !execCall.MatchString(code) {
		return "", false
	}
	var out []string
	for _, m := range execCmd.FindAllStringSubmatch(code, -1) {
		var s string
		if json.Unmarshal([]byte(m[1]), &s) != nil {
			s = escaped.ReplaceAllStringFunc(m[1][1:len(m[1])-1], func(e string) string {
				if e == `\n` {
					return "\n"
				}
				return e[1:]
			})
		}
		out = append(out, s)
	}
	if len(out) > 0 {
		return strings.Join(out, "\n"), true
	}
	for _, m := range execCall.FindAllStringSubmatch(code, -1) {
		if !slices.Contains(out, m[1]) {
			out = append(out, m[1])
		}
	}
	return strings.Join(out, ", "), true
}

// Fields decodes a tool input object with lower-case keys.
func Fields(input json.RawMessage) map[string]any {
	var obj map[string]any
	_ = json.Unmarshal(input, &obj)
	out := make(map[string]any, len(obj))
	for k, v := range obj {
		out[strings.ToLower(k)] = v
	}
	return out
}

// Str is a string value, or a list of strings joined.
func Str(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case []any:
		parts := make([]string, 0, len(x))
		for _, item := range x {
			s, ok := item.(string)
			if !ok {
				return ""
			}
			parts = append(parts, s)
		}
		return strings.Join(parts, " ")
	}
	return ""
}

// Questions are the questions a tool call asks.
func Questions(input json.RawMessage) []string {
	list, _ := Fields(input)["questions"].([]any)
	var out []string
	for _, q := range list {
		obj, _ := q.(map[string]any)
		if text, ok := obj["question"].(string); ok {
			out = append(out, text)
		}
	}
	return out
}

func argument(input json.RawMessage) (string, string) {
	var s string
	if json.Unmarshal(input, &s) == nil {
		if commands, ok := ExecScript(s); ok {
			return commands, "command"
		}
		return s, ""
	}
	fields := Fields(input)
	for _, key := range summaryKeys {
		if text := Str(fields[key]); strings.TrimSpace(text) != "" {
			switch key {
			case "command", "cmd":
				return text, "command"
			case "file_path", "path":
				return text, "path"
			}
			return text, ""
		}
	}
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	for _, k := range keys {
		if text := Str(fields[k]); strings.TrimSpace(text) != "" {
			return text, ""
		}
	}
	return "", ""
}

// Tool is a call's one-line summary, and the whole argument when the line lost some of it.
func Tool(input json.RawMessage) (summary, full string) {
	if asked := cut(strings.Join(Questions(input), "\n"), fullChars); asked != "" {
		return Clip(asked), asked
	}
	text, kind := argument(input)
	whole := strings.TrimSpace(text)
	switch kind {
	case "command":
		summary = Command(whole)
	case "path":
		summary = Path(strings.Join(strings.Fields(whole), " "))
	default:
		summary = Clip(whole)
	}
	if summary != whole {
		full = cut(whole, fullChars)
	}
	return summary, full
}
