package files

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui/editor"
)

func displayViewText(text string, mode int) string {
	if mode != modeEdit && strings.HasSuffix(text, "\n") {
		return strings.TrimSuffix(text, "\n")
	}
	return text
}

var hunkStartRe = regexp.MustCompile(`^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@`)

// reversePatch returns the old side of a unified patch applied against
// current, so the editor can draw its change bars over the new text.
func reversePatch(current, patch string) string {
	cur := strings.Split(current, "\n")
	var out []string
	pos := 0
	lines := strings.Split(patch, "\n")
	for i := 0; i < len(lines); i++ {
		m := hunkStartRe.FindStringSubmatch(lines[i])
		if m == nil {
			continue
		}
		newStart, _ := strconv.Atoi(m[2])
		if newStart < 1 {
			newStart = 1
		}
		for pos < newStart-1 && pos < len(cur) {
			out = append(out, cur[pos])
			pos++
		}
		for i++; i < len(lines); i++ {
			l := lines[i]
			if strings.HasPrefix(l, "@@ ") || strings.HasPrefix(l, "diff --git ") {
				i--
				break
			}
			if l == "" || strings.HasPrefix(l, `\`) {
				continue
			}
			switch l[0] {
			case ' ':
				out = append(out, l[1:])
				pos++
			case '-':
				out = append(out, l[1:])
			case '+':
				pos++
			}
		}
	}
	for pos < len(cur) {
		out = append(out, cur[pos])
		pos++
	}
	return strings.Join(out, "\n")
}

func (m *Model) loadDiffBase(s *session, c *fileContent) {
	if c == nil || c.kind != contentText || c.diffBaseLoaded {
		return
	}
	c.diffBaseLoaded = true
	m.async(func() error {
		var prev previewReply
		if err := m.do("diff.file", map[string]any{"taskId": s.id, "path": c.path, "scope": "working"}, &prev); err != nil || prev.Kind != "diff" {
			return nil
		}
		old := reversePatch(c.text, prev.Text)
		m.dispatch(func() {
			if s.content != c || c.editor == nil {
				return
			}
			buf := editor.NewBuffer(old)
			if l := editor.LanguageFor(c.path); l != nil {
				buf.SetLanguage(l)
			}
			c.editor.DiffBase = buf
			c.editor.Refresh()
			m.bump(s)
		})
		return nil
	}, func(error) {})
}
