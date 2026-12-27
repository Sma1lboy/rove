package rich

import (
	st "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/theme"
)

// markdownTheme follows rove-web's MD_* classes.
func markdownTheme(p theme.Palettes, sz theme.TypeScale) *markdown.Theme {
	th := theme.MarkdownTheme(p.Light, p.Dark)
	body, meta := sz.Body(), sz.Meta()
	pick := func(f func(theme.Palette) st.Color) st.Color { return st.LightDark(f(p.Light), f(p.Dark)) }
	th.FontSize = body
	th.LineHeight = 1.5
	th.CodeLineHeight = 1.45
	th.CodeFont = theme.MonoFont
	th.CodeSize = meta / body
	th.InlineCodeSize = meta / body
	th.InlineCodePadding = 4 / body
	th.Text = pick(ink)
	th.Strong = th.Text
	th.Muted = th.Text
	th.Link = pick(func(p theme.Palette) st.Color { return p.Accent })
	th.QuoteText = pick(muted)
	th.QuoteBar = pick(line)
	th.QuoteBarWidth = 2
	th.StrongWeight = st.Bold
	th.LinkWeight = 0
	th.LinkUnderline = true
	th.BlockSpacing = 8 / body
	th.ItemSpacing = 2 / body
	th.ListIndent = 24 / body
	th.TableBorder = pick(line)
	th.TableHeader = pick(inset)
	// rove-web's py-1 on a normal line; these cells keep the 1.5 one.
	th.TableCellPadding = [2]float32{8 / body, 2 / body}
	th.CodeBackground = pick(inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockPadding = 8 / body
	th.CodeBlockRadius = 6
	for i, size := range [6]float32{1.17, 1.17, 1, 0.83, 0.67, 0.67} {
		th.Headings[i] = markdown.HeadingStyle{Size: size, Weight: st.Semibold, Color: th.Text, Top: 12 / body, Bottom: 8 / body}
	}
	// Code is one colour, as in rove-web's MD_PRE.
	th.CodeColors = &markdown.CodeColors{Text: th.Text}
	for i := range th.CodeColors.Tokens {
		th.CodeColors.Tokens[i] = markdown.TokenStyle{Color: th.Text}
	}
	return th
}
