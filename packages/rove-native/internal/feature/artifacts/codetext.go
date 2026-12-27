package artifacts

import (
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/syntax"

	"rove-native/internal/theme"
)

const mostColoured = 200_000

var (
	cellMagicRe = regexp.MustCompile(`^\s*%%(\w+)`)
	knownMagic  = map[string]bool{"bash": true, "sh": true, "html": true, "svg": true, "javascript": true, "js": true, "sql": true, "ruby": true, "markdown": true, "latex": true}
	grammars    = map[string]string{"ipython": "python", "ipython3": "python", "python3": "python", "sagemath": "python", "svg": "html", "shell": "bash"}
)

func grammarOf(language, source string) string {
	name := language
	if m := cellMagicRe.FindStringSubmatch(source); m != nil {
		if magic := strings.ToLower(m[1]); knownMagic[magic] {
			name = magic
		}
	}
	if g, ok := grammars[name]; ok {
		return g
	}
	return name
}

func tokenColor(p theme.Palette, kind syntax.TokenKind) s.Color {
	switch kind {
	case syntax.TokenKeyword, syntax.TokenTag:
		return p.SyntaxKeyword
	case syntax.TokenOperator:
		return p.SyntaxOperator
	case syntax.TokenType, syntax.TokenMeta:
		return p.SyntaxType
	case syntax.TokenFunction, syntax.TokenProperty, syntax.TokenAttribute, syntax.TokenEscape:
		return p.SyntaxFunction
	case syntax.TokenConstant, syntax.TokenNumber:
		return p.SyntaxNumber
	case syntax.TokenString, syntax.TokenRegexp:
		return p.SyntaxString
	case syntax.TokenComment:
		return p.SyntaxComment
	}
	return p.Ink
}

// codeSpans colors source as its language reads it, or leaves it plain.
func codeSpans(p theme.Palette, language, source string) []ui.Span {
	lang := syntax.LanguageNamed(grammarOf(language, source))
	if lang == nil || lang.Tokenizer == nil || len(source) > mostColoured {
		return []ui.Span{{Text: source}}
	}
	var out []ui.Span
	var toks []syntax.Token
	var state uint64
	for n, line := range strings.Split(source, "\n") {
		if n > 0 {
			out = append(out, ui.Span{Text: "\n"})
		}
		toks, state = lang.Tokenizer.Tokenize(line, state, toks[:0])
		from := 0
		for _, t := range toks {
			end := min(t.End, len(line))
			if end <= from {
				continue
			}
			out = append(out, ui.Span{Text: line[from:end], Style: s.TextColor(tokenColor(p, t.Kind))})
			from = end
		}
		if from < len(line) {
			out = append(out, ui.Span{Text: line[from:]})
		}
	}
	return out
}
