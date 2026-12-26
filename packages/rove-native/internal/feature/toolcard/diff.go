package toolcard

import (
	"fmt"
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

type diffSpec struct {
	Path     string
	Old      string
	New      string
	Patch    *editor.FilePatch
	Caption  string
	CutRange string
}

func diffSpecs(t feature.ToolData, info toolInfo) []diffSpec {
	obj := info.obj
	raw := info.raw
	path := pathOf(obj, raw)
	switch info.kind {
	case kindWrite:
		content := str(obj, "content", "text", "file_text", "new_string", "new_text")
		if content == "" && len(obj) == 0 {
			content = raw
		}
		if content == "" {
			return nil
		}
		return []diffSpec{{Path: path, New: content}}
	case kindEdit:
		if edits := arrayOf(obj, "edits"); len(edits) > 0 {
			var out []diffSpec
			for _, e := range edits {
				old := str(e, "old_string", "oldtext", "old_str", "old", "before")
				nw := str(e, "new_string", "newtext", "new_str", "new", "after")
				if old == "" && nw == "" {
					continue
				}
				out = append(out, diffSpec{Path: path, Old: old, New: nw})
			}
			if len(out) > 1 {
				tpl := i18n.Peek("toolcard.editN")
				for i := range out {
					out[i].Caption = fmt.Sprintf(tpl, i+1, len(out))
				}
			}
			if len(out) > 0 {
				return out
			}
		}
		old := str(obj, "old_string", "oldtext", "old_str", "old", "before")
		nw := str(obj, "new_string", "newtext", "new_str", "new", "after", "new_source")
		if old != "" || nw != "" {
			return []diffSpec{{Path: path, Old: old, New: nw}}
		}
		patchText := str(obj, "input", "patch", "diff")
		if patchText == "" {
			patchText = raw
		}
		if specs := extractUnifiedPatch(patchText); len(specs) > 0 {
			return specs
		}
		if specs := parseAtEdit(patchText, path); len(specs) > 0 {
			return specs
		}
		if specs := parseHashline(patchText); len(specs) > 0 {
			return specs
		}
		if specs := extractUnifiedPatch(t.Output); len(specs) > 0 {
			return specs
		}
	}
	return nil
}

var patchStartRE = regexp.MustCompile(`^@@ -\d+`)

func extractUnifiedPatch(text string) []diffSpec {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	lines := strings.Split(text, "\n")
	offset, at := 0, -1
	for i, line := range lines {
		trim := strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(trim, "diff --git ") ||
			(strings.HasPrefix(trim, "--- ") && i+1 < len(lines) && strings.HasPrefix(strings.TrimSuffix(lines[i+1], "\r"), "+++ ")) ||
			patchStartRE.MatchString(trim) {
			at = i
			break
		}
		offset += len(line) + 1
	}
	if at < 0 {
		return nil
	}
	files, err := editor.ParsePatch(text[offset:])
	if err != nil || len(files) == 0 || (len(files[0].Hunks) == 0 && !files[0].Binary) {
		return nil
	}
	specs := make([]diffSpec, 0, len(files))
	for i := range files {
		f := files[i]
		p := f.NewName
		if p == "" {
			p = f.OldName
		}
		if len(files) > 1 {
			specs = append(specs, diffSpec{Path: p, Patch: &f, Caption: p})
		} else {
			specs = append(specs, diffSpec{Path: p, Patch: &f})
		}
	}
	return specs
}

var (
	sectionRE = regexp.MustCompile(`^\[(.+)\]$`)
	hashEndRE = regexp.MustCompile(`#[0-9A-Fa-f]{4,}$`)
	putRE     = regexp.MustCompile(`^PUT\s+(?:([<>])(\d+)|(\d+)(?:\.=(\d+))?)\s*:`)
	cutRE     = regexp.MustCompile(`^CUT\s+(\d+)(?:\.=(\d+))?`)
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

func isHashlineBoundary(line string) bool {
	trim := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
	return strings.HasPrefix(trim, "[") && strings.HasSuffix(trim, "]") ||
		putRE.MatchString(trim) || cutRE.MatchString(trim)
}

func parseAtEdit(text, defaultPath string) []diffSpec {
	stripZW := strings.NewReplacer("\u200c", "", "\u200b", "", "\u2060", "")
	lines := strings.Split(text, "\n")
	if len(lines) == 0 {
		return nil
	}
	first := strings.TrimSpace(stripZW.Replace(lines[0]))
	if !strings.HasPrefix(first, "@@") {
		return nil
	}
	path := defaultPath
	var out []diffSpec
	var oldLines, newLines []string
	inFind, inRep := false, false
	flush := func() {
		if !inFind && !inRep {
			return
		}
		for len(oldLines) > 0 && oldLines[len(oldLines)-1] == "" {
			oldLines = oldLines[:len(oldLines)-1]
		}
		for len(newLines) > 0 && newLines[len(newLines)-1] == "" {
			newLines = newLines[:len(newLines)-1]
		}
		if len(oldLines) > 0 || len(newLines) > 0 {
			out = append(out, diffSpec{Path: path, Old: strings.Join(oldLines, "\n"), New: strings.Join(newLines, "\n")})
		}
		oldLines, newLines = nil, nil
		inFind, inRep = false, false
	}
	for _, raw := range lines {
		line := strings.TrimSuffix(raw, "\r")
		trim := strings.TrimSpace(stripZW.Replace(line))
		if strings.HasPrefix(trim, "@@") {
			rest := strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(trim, "@@"), ":"))
			switch {
			case strings.HasPrefix(rest, "open "):
				flush()
				path = strings.TrimSpace(strings.TrimPrefix(rest, "open "))
			case rest == "find":
				flush()
				inFind, inRep = true, false
			case rest == "rep" || rest == "repn":
				inFind, inRep = false, true
			default:
				return nil
			}
			continue
		}
		if inFind {
			oldLines = append(oldLines, line)
		} else if inRep {
			newLines = append(newLines, line)
		}
	}
	flush()
	if len(out) > 1 {
		tpl := i18n.Peek("toolcard.editN")
		for i := range out {
			out[i].Caption = fmt.Sprintf(tpl, i+1, len(out))
		}
	}
	return out
}

func plainRange(start, end string) string {
	if end == "" || end == start {
		return start
	}
	return start + "–" + end
}

func parseHashline(text string) []diffSpec {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	lines := strings.Split(text, "\n")
	var out []diffSpec
	path := ""
	for i := 0; i < len(lines); i++ {
		trim := strings.TrimSpace(strings.TrimSuffix(lines[i], "\r"))
		if trim == "" {
			continue
		}
		if p := sectionPath(trim); p != "" {
			path = p
			continue
		}
		if m := putRE.FindStringSubmatch(trim); m != nil {
			var body []string
			for j := i + 1; j < len(lines); j++ {
				if isHashlineBoundary(lines[j]) {
					break
				}
				line := strings.TrimSuffix(lines[j], "\r")
				body = append(body, strings.TrimPrefix(line, "+"))
				i = j
			}
			for len(body) > 0 && strings.TrimSpace(body[len(body)-1]) == "" {
				body = body[:len(body)-1]
			}
			out = append(out, diffSpec{Path: path, New: strings.Join(body, "\n")})
			continue
		}
		if m := cutRE.FindStringSubmatch(trim); m != nil {
			out = append(out, diffSpec{Path: path, CutRange: plainRange(m[1], m[2])})
			continue
		}
	}
	var edits []int
	for i := range out {
		if out[i].CutRange == "" {
			edits = append(edits, i)
		}
	}
	if len(edits) > 1 {
		tpl := i18n.Peek("toolcard.editN")
		for n, i := range edits {
			out[i].Caption = fmt.Sprintf(tpl, n+1, len(edits))
		}
	}
	return out
}

func withNewline(text string) string {
	if text == "" || strings.HasSuffix(text, "\n") {
		return text
	}
	return text + "\n"
}

func setDiffStyle(d *editor.DiffState, p theme.Palette, bg s.Color) {
	d.Theme = editorTheme(p, bg, p.Muted)
}

func patchSnippet(p *editor.FilePatch) (string, string) {
	var oldLines, newLines []string
	for hi, h := range p.Hunks {
		if hi > 0 {
			oldLines = append(oldLines, "")
			newLines = append(newLines, "")
		}
		for _, line := range h.Lines {
			if line == "" || strings.HasPrefix(line, "\\") {
				continue
			}
			switch line[0] {
			case ' ':
				oldLines = append(oldLines, line[1:])
				newLines = append(newLines, line[1:])
			case '-':
				oldLines = append(oldLines, line[1:])
			case '+':
				newLines = append(newLines, line[1:])
			}
		}
	}
	return strings.Join(oldLines, "\n"), strings.Join(newLines, "\n")
}

func padLines(text string) string {
	if text == "" {
		return ""
	}
	lines := strings.Split(strings.TrimSuffix(text, "\n"), "\n")
	for i := range lines {
		lines[i] = " " + lines[i]
	}
	return strings.Join(lines, "\n")
}

func buildDiffState(spec diffSpec, p theme.Palette, bg s.Color, font float32) *editor.DiffState {
	d := &editor.DiffState{
		Layout:         editor.DiffUnified,
		FitContent:     true,
		Wrap:           true,
		Font:           editor.Font{Size: font},
		LineHeight:     1.45,
		Inline:         editor.DiffInlineNone,
		Indicators:     editor.DiffClassic,
		NoLineNumbers:  true,
		NoScrollbars:   true,
		NoCaretFind:    true,
		KeepScrollbars: false,
	}
	setDiffStyle(d, p, bg)
	lang := editor.LanguageFor(basePath(spec.Path))
	oldText, newText := spec.Old, spec.New
	if spec.Patch != nil {
		oldText, newText = patchSnippet(spec.Patch)
	}
	d.Old = editor.NewBuffer(withNewline(padLines(oldText)))
	d.New = editor.NewBuffer(withNewline(padLines(newText)))
	if lang != nil {
		d.Old.SetLanguage(lang)
		d.New.SetLanguage(lang)
	}
	return d
}

func editorTheme(p theme.Palette, bg, text s.Color) *editor.Theme {
	th := &editor.Theme{
		Background:        bg,
		Transparent:       true,
		Text:              text,
		LineNumber:        p.Subtle,
		ActiveLineNumber:  p.Subtle,
		ActiveLine:        p.Inset,
		GutterBorder:      p.Inset,
		StickyBorder:      p.Line,
		Selection:         p.AccentSoft,
		InactiveSelection: p.AccentSoft,
		Cursor:            p.Accent,
		MatchingBracket:   p.Inset,
		Match:             p.AccentSoft,
		CurrentMatch:      p.Accent.Alpha(0.35),
		Occurrence:        p.Hover,
		IndentGuide:       p.LineFaint,
		ActiveIndentGuide: p.Line,
		WrapGuide:         p.LineFaint,
		Whitespace:        p.Subtle,
		Error:             p.Error,
		Warning:           p.Warning,
		Info:              p.Info,
		Hint:              p.Subtle,
		Added:             p.DiffAdded,
		Deleted:           p.DiffRemoved,
		Modified:          p.Info,
	}
	th.Brackets = [4]s.Color{p.SyntaxKeyword, p.SyntaxFunction, p.SyntaxString, p.SyntaxNumber}
	for k := range th.Tokens {
		th.Tokens[k] = editor.TokenStyle{Color: tokenColor(editor.TokenKind(k), p)}
	}
	th.Tokens[editor.TokenComment].Italic = true
	th.Tokens[editor.TokenHeading].Bold = true
	th.Tokens[editor.TokenStrong].Bold = true
	th.Tokens[editor.TokenEmphasis].Italic = true
	return th
}

func tokenColor(k editor.TokenKind, p theme.Palette) s.Color {
	switch k {
	case editor.TokenText:
		return p.Ink
	case editor.TokenKeyword:
		return p.SyntaxKeyword
	case editor.TokenOperator:
		return p.SyntaxOperator
	case editor.TokenType, editor.TokenMeta:
		return p.SyntaxType
	case editor.TokenFunction, editor.TokenProperty, editor.TokenAttribute, editor.TokenHeading:
		return p.SyntaxFunction
	case editor.TokenConstant, editor.TokenNumber:
		return p.SyntaxNumber
	case editor.TokenString, editor.TokenEscape, editor.TokenRegexp, editor.TokenCode, editor.TokenLink:
		return p.SyntaxString
	case editor.TokenTag:
		return p.SyntaxKeyword
	case editor.TokenComment:
		return p.SyntaxComment
	case editor.TokenPunctuation:
		return p.Muted
	case editor.TokenInserted:
		return p.DiffAdded
	case editor.TokenDeleted:
		return p.DiffRemoved
	case editor.TokenInvalid:
		return p.Error
	}
	return p.Ink
}
