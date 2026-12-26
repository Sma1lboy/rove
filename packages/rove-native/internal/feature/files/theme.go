package files

import (
	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/syntax"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func editorTheme(p theme.Palettes) *editor.Theme {
	ld := func(f func(theme.Palette) style.Color) style.Color {
		return style.LightDark(f(p.Light), f(p.Dark))
	}
	th := &editor.Theme{
		Background: ld(func(x theme.Palette) style.Color { return x.Paper }),
		Text:       ld(func(x theme.Palette) style.Color { return x.Ink }),
		LineNumber: ld(func(x theme.Palette) style.Color { return x.Muted }),
		Added:      ld(func(x theme.Palette) style.Color { return x.DiffAdded }),
		Deleted:    ld(func(x theme.Palette) style.Color { return x.DiffRemoved }),
		Modified:   ld(func(x theme.Palette) style.Color { return x.Muted }),
	}
	tok := func(k editor.TokenKind, f func(theme.Palette) style.Color) {
		th.Tokens[k].Color = ld(f)
	}
	tok(syntax.TokenKeyword, func(x theme.Palette) style.Color { return x.SyntaxKeyword })
	tok(syntax.TokenOperator, func(x theme.Palette) style.Color { return x.SyntaxOperator })
	tok(syntax.TokenType, func(x theme.Palette) style.Color { return x.SyntaxType })
	tok(syntax.TokenFunction, func(x theme.Palette) style.Color { return x.SyntaxFunction })
	tok(syntax.TokenMeta, func(x theme.Palette) style.Color { return x.SyntaxType })
	tok(syntax.TokenProperty, func(x theme.Palette) style.Color { return x.SyntaxFunction })
	tok(syntax.TokenConstant, func(x theme.Palette) style.Color { return x.SyntaxNumber })
	tok(syntax.TokenNumber, func(x theme.Palette) style.Color { return x.SyntaxNumber })
	tok(syntax.TokenAttribute, func(x theme.Palette) style.Color { return x.SyntaxFunction })
	tok(syntax.TokenString, func(x theme.Palette) style.Color { return x.SyntaxString })
	tok(syntax.TokenEscape, func(x theme.Palette) style.Color { return x.SyntaxFunction })
	tok(syntax.TokenRegexp, func(x theme.Palette) style.Color { return x.SyntaxString })
	tok(syntax.TokenTag, func(x theme.Palette) style.Color { return x.SyntaxKeyword })
	tok(syntax.TokenComment, func(x theme.Palette) style.Color { return x.SyntaxComment })
	tok(syntax.TokenHeading, func(x theme.Palette) style.Color { return x.SyntaxFunction })
	tok(syntax.TokenLink, func(x theme.Palette) style.Color { return x.SyntaxString })
	tok(syntax.TokenCode, func(x theme.Palette) style.Color { return x.SyntaxString })
	tok(syntax.TokenInserted, func(x theme.Palette) style.Color { return x.Success })
	tok(syntax.TokenDeleted, func(x theme.Palette) style.Color { return x.Error })
	tok(syntax.TokenInvalid, func(x theme.Palette) style.Color { return x.Error })
	tok(syntax.TokenStrong, func(x theme.Palette) style.Color { return x.Ink })
	tok(syntax.TokenEmphasis, func(x theme.Palette) style.Color { return x.Ink })
	th.Tokens[syntax.TokenComment].Italic = true
	th.Tokens[syntax.TokenHeading].Bold = true
	th.Tokens[syntax.TokenStrong].Bold = true
	th.Tokens[syntax.TokenEmphasis].Italic = true
	return th
}
