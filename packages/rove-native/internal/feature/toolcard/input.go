package toolcard

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

func parseInput(raw json.RawMessage) (string, map[string]any) {
	if len(raw) == 0 {
		return "", nil
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return strings.TrimSpace(string(raw)), nil
	}
	switch x := v.(type) {
	case string:
		return x, nil
	case map[string]any:
		lower := make(map[string]any, len(x))
		for k, val := range x {
			lower[strings.ToLower(k)] = val
		}
		return "", lower
	}
	return strings.TrimSpace(string(raw)), nil
}

func str(m map[string]any, keys ...string) string {
	for _, key := range keys {
		v, ok := m[key]
		if !ok {
			continue
		}
		switch x := v.(type) {
		case string:
			if strings.TrimSpace(x) != "" {
				return x
			}
		case []any:
			var parts []string
			for _, item := range x {
				if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
					parts = append(parts, s)
				}
			}
			if len(parts) > 0 {
				return strings.Join(parts, " ")
			}
		case float64:
			return formatNumber(x)
		}
	}
	return ""
}

func formatNumber(f float64) string {
	if f == float64(int64(f)) {
		b, _ := json.Marshal(int64(f))
		return string(b)
	}
	b, _ := json.Marshal(f)
	return string(b)
}

func boolean(m map[string]any, keys ...string) bool {
	for _, key := range keys {
		if v, ok := m[key]; ok {
			if b, ok := v.(bool); ok && b {
				return true
			}
		}
	}
	return false
}

func arrayOf(m map[string]any, keys ...string) []map[string]any {
	for _, key := range keys {
		raw, ok := m[key]
		if !ok {
			continue
		}
		list, ok := raw.([]any)
		if !ok {
			continue
		}
		out := make([]map[string]any, 0, len(list))
		for _, item := range list {
			obj, ok := item.(map[string]any)
			if !ok {
				if s, ok := item.(string); ok {
					obj = map[string]any{"text": s}
				} else {
					continue
				}
			}
			lower := make(map[string]any, len(obj))
			for k, v := range obj {
				lower[strings.ToLower(k)] = v
			}
			out = append(out, lower)
		}
		return out
	}
	return nil
}

func firstLine(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if s := strings.TrimSpace(line); s != "" {
			return strings.Join(strings.Fields(s), " ")
		}
	}
	return ""
}

func clip(text string, max int) string {
	text = strings.Join(strings.Fields(text), " ")
	if utf8.RuneCountInString(text) <= max {
		return text
	}
	r := []rune(text)
	return string(r[:max-1]) + "…"
}

func clipPath(p string, max int) string {
	p = strings.TrimSpace(p)
	if utf8.RuneCountInString(p) <= max {
		return p
	}
	r := []rune(p)
	return "…" + string(r[len(r)-(max-1):])
}

func basePath(p string) string {
	p = strings.TrimRight(strings.ReplaceAll(p, "\\", "/"), "/")
	if i := strings.LastIndex(p, "/"); i >= 0 {
		return p[i+1:]
	}
	return p
}

func urlHost(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return ""
	}
	return strings.TrimPrefix(u.Host, "www.")
}

func pathOf(m map[string]any, raw string) string {
	if p := str(m, "file_path", "filepath", "path", "notebook_path", "target_file", "absolute_path", "filename", "file"); p != "" {
		return p
	}
	if p := hashlinePath(raw); p != "" {
		return p
	}
	if p := hashlinePath(str(m, "input", "patch", "diff")); p != "" {
		return p
	}
	return ""
}

func lineCount(text string) int {
	if text == "" {
		return 0
	}
	n := strings.Count(text, "\n") + 1
	if strings.HasSuffix(text, "\n") {
		n--
	}
	return n
}

var (
	sectionRE = regexp.MustCompile(`^\[(.+)\]$`)
	hashEndRE = regexp.MustCompile(`#[0-9A-Fa-f]{4,}$`)
)

func sectionPath(line string) string {
	line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
	m := sectionRE.FindStringSubmatch(line)
	if m == nil {
		return ""
	}
	return hashEndRE.ReplaceAllString(m[1], "")
}

func hashlinePath(text string) string {
	for _, line := range strings.Split(text, "\n") {
		if p := sectionPath(line); p != "" {
			return p
		}
	}
	return ""
}
