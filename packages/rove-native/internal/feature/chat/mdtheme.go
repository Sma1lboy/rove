package chat

import (
	st "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

func chatMarkdownTheme(p theme.Palettes, sz theme.TypeScale) *markdown.Theme {
	th := theme.MarkdownTheme(p.Light, p.Dark)
	body := sz.Body()
	meta := sz.Meta()
	th.FontSize = body
	th.LineHeight = 1.5
	th.CodeLineHeight = 1.45
	th.CodeSize = meta / body
	th.InlineCodeSize = meta / body
	th.InlineCodePadding = 4.0 / body
	th.Text = st.LightDark(p.Light.Ink, p.Dark.Ink)
	th.Strong = th.Text
	th.Muted = th.Text
	th.Link = st.LightDark(p.Light.Accent, p.Dark.Accent)
	th.QuoteText = st.LightDark(p.Light.Muted, p.Dark.Muted)
	th.QuoteBar = st.LightDark(p.Light.Line, p.Dark.Line)
	th.QuoteBarWidth = 2
	th.StrongWeight = st.Bold
	th.LinkWeight = 0
	th.LinkUnderline = true
	th.BlockSpacing = 8.0 / body
	th.ItemSpacing = 2.0 / body
	th.ListIndent = 24.0 / body
	th.TableBorder = st.LightDark(p.Light.Line, p.Dark.Line)
	th.TableHeader = st.LightDark(p.Light.Inset, p.Dark.Inset)
	th.TableCellPadding = [2]float32{8.0 / body, 2.0 / body}
	th.CodeBackground = st.LightDark(p.Light.Inset, p.Dark.Inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockPadding = 8.0 / body
	th.CodeBlockRadius = 6
	sizes := [6]float32{1.17, 1.17, 1, 0.83, 0.67, 0.67}
	for i := range th.Headings {
		th.Headings[i].Size = sizes[i]
		th.Headings[i].Weight = st.Semibold
		th.Headings[i].Color = th.Text
		th.Headings[i].Rule = false
		th.Headings[i].Top = 12.0 / body
		th.Headings[i].Bottom = 8.0 / body
	}
	ink := st.LightDark(p.Light.Ink, p.Dark.Ink)
	cc := &markdown.CodeColors{Text: ink}
	for i := range cc.Tokens {
		cc.Tokens[i] = markdown.TokenStyle{Color: ink}
	}
	th.CodeColors = cc
	return th
}

func (m *Model) setMarkdownTheme() {
	p := m.app.Palettes.Peek()
	m.setMarkdown(p)
}

func (m *Model) setMarkdown(p theme.Palettes) {
	m.md.Theme = chatMarkdownTheme(p, kit.Type(m.app))
	m.userMD.Theme, m.userMD.CodeBlock, m.userMD.Block = m.md.Theme, m.md.CodeBlock, m.md.Block
	m.userMD.PreserveLineBreaks = true
}

func (m *Model) applyPalettes(p theme.Palettes) {
	m.setMarkdown(p)
	m.themeGen.Set(m.themeGen.Peek() + 1)
}
