package chat

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown/parser"

	"rove-native/internal/icons"
)

type inlineLook struct {
	strong bool
	em     bool
	strike bool
	code   bool
}

func (m *Model) installMarkdownBlocks() {
	m.md.Block = m.markdownBlock
}

func (m *Model) markdownBlock(d *parser.Document, i int) bool {
	b := d.Block(i)
	switch b.Kind {
	case parser.List:
		if !simpleList(d, i) {
			return false
		}
		m.customList(d, i)
		return true
	case parser.Quote:
		if b.Alert != parser.NoAlert || !simpleQuote(d, i) {
			return false
		}
		m.customQuote(d, i)
		return true
	case parser.Table:
		m.customTable(d, i)
		return true
	}
	return false
}

func simpleList(d *parser.Document, i int) bool {
	for item := range d.Children(i) {
		if d.Block(item).Kind != parser.Item {
			return false
		}
		for child := range d.Children(item) {
			switch d.Block(child).Kind {
			case parser.Paragraph:
			case parser.List:
				if !simpleList(d, child) {
					return false
				}
			default:
				return false
			}
		}
	}
	return true
}

func simpleQuote(d *parser.Document, i int) bool {
	for child := range d.Children(i) {
		if d.Block(child).Kind != parser.Paragraph {
			return false
		}
	}
	return true
}

func (m *Model) customList(d *parser.Document, i int) {
	b := d.Block(i)
	n := b.Number
	if n == 0 {
		n = 1
	}
	ui.Column().Role(ui.RoleList).Style(s.Width(s.Fill), s.Gap(2), s.MarginBottom(8)).Children(func() {
		for item := range d.Children(i) {
			ib := d.Block(item)
			number := n
			n++
			ui.Row().Role(ui.RoleListItem).Style(s.Width(s.Fill), s.Align(s.Start)).Children(func() {
				m.listMarker(d, item, ib, b, number)
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
					for child := range d.Children(item) {
						cb := d.Block(child)
						switch cb.Kind {
						case parser.Paragraph:
							m.inlineParagraph(d, child)
						case parser.List:
							m.customList(d, child)
						}
					}
				})
			})
		}
	})
}

func (m *Model) listMarker(d *parser.Document, item int, ib *parser.Block, list *parser.Block, number int) {
	app := m.app
	lineH := bodySize(app)() * 1.5
	ordered := list.Ordered && ib.Task == parser.NoTask
	justify := s.Center
	if ordered {
		justify = s.Start
	}
	ui.Row().Style(s.Width(24), s.Height(lineH), s.NoShrink(true), s.Justify(justify), s.Align(s.Center)).Children(func() {
		if ib.Task != parser.NoTask {
			done := ib.Task == parser.Checked
			plain := ""
			for child := range d.Children(item) {
				if d.Block(child).Kind == parser.Paragraph {
					plain = parser.PlainText(d.Inlines(child))
					break
				}
			}
			box := ui.Box().Role(ui.RoleCheckBox).ReadOnly(true).Checked(func() bool { return done }).Label(plain).
				Style(
					s.Width(16), s.Height(16), s.Radius(3), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
					s.BorderWidth(1),
					s.Background(func() s.Color {
						if done {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Inset
					}),
					s.BorderColor(func() s.Color {
						if done {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Line
					}),
				)
			box.Children(func() {
				if done {
					icons.Icon("check").Style(
						s.Width(11), s.Height(11),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					)
				}
			})
			return
		}
		if list.Ordered {
			ui.Text(fmt.Sprintf("%d%c", number, list.Marker)).Style(
				s.FontSize(bodySize(app)), s.LineHeight(1.5), s.TextAlign(s.End),
				s.Width(18),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		ui.Box().Style(
			s.Width(24), s.Height(lineH), s.Align(s.Center), s.Justify(s.Center),
		).Children(func() {
			ui.Box().Style(
				s.Width(5), s.Height(5), s.Radius(999),
				s.Background(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}

func (m *Model) inlineParagraph(d *parser.Document, i int) {
	app := m.app
	ui.RichText(func() { m.inlineRuns(d, d.Inlines(i), 0, len(d.Inlines(i)), inlineLook{}) }).
		Style(
			s.FontSize(bodySize(app)), s.LineHeight(1.5), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
}

func (m *Model) inlineRuns(d *parser.Document, in []parser.Inline, from, to int, look inlineLook) {
	app := m.app
	for i := from; i < to && i < len(in); {
		n := in[i]
		next := n.Next
		if next <= i {
			next = i + 1
		}
		switch n.Kind {
		case parser.Text, parser.HTML, parser.Math, parser.Mention, parser.Reference:
			ui.Text(n.Text).Style(m.inlineStyle(look)...)
		case parser.SoftBreak:
			ui.Text(" ")
		case parser.LineBreak:
			ui.Text("\n")
		case parser.Code:
			ui.Text(n.Text).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.Padding(0, 3), s.Radius(3),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		case parser.Strong:
			sub := look
			sub.strong = true
			m.inlineRuns(d, in, i+1, next, sub)
		case parser.Emphasis:
			sub := look
			sub.em = true
			m.inlineRuns(d, in, i+1, next, sub)
		case parser.Strikethrough:
			sub := look
			sub.strike = true
			m.inlineRuns(d, in, i+1, next, sub)
		case parser.Link:
			label := parser.PlainText(in[i+1 : next])
			if label == "" {
				label = n.Dest
			}
			ui.Link(label, n.Dest).Style(
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				s.Underline(true),
			)
		case parser.Image:
			label := parser.PlainText(in[i+1 : next])
			if label == "" {
				label = n.Dest
			}
			ui.Text(label).Style(m.inlineStyle(look)...)
		default:
			ui.Text(n.Text).Style(m.inlineStyle(look)...)
		}
		i = next
	}
}

func (m *Model) inlineStyle(look inlineLook) []s.Attr {
	app := m.app
	attrs := []s.Attr{
		s.FontSize(bodySize(app)),
		s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	}
	if look.strong {
		attrs = append(attrs, s.FontWeight(s.Semibold))
	}
	if look.em {
		attrs = append(attrs, s.Italic(true))
	}
	if look.strike {
		attrs = append(attrs, s.Strikethrough(true))
	}
	if look.code {
		attrs = append(attrs,
			s.Font("monospace"), s.FontSize(metaSize(app)),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.Padding(0, 3), s.Radius(3),
		)
	}
	return attrs
}

func (m *Model) customQuote(d *parser.Document, i int) {
	app := m.app
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Stretch), s.MarginBottom(8)).Children(func() {
		ui.Box().Style(
			s.Width(2), s.NoShrink(true),
			s.Background(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Column().Style(
			s.Grow(1), s.MinWidth(0), s.PaddingLeft(8), s.Gap(4),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		).Children(func() {
			for child := range d.Children(i) {
				ui.RichText(func() {
					in := d.Inlines(child)
					m.inlineRuns(d, in, 0, len(in), inlineLook{})
				}).Style(
					s.FontSize(bodySize(app)), s.LineHeight(1.5), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
	})
}

type tableCell struct {
	block  int
	text   string
	width  float32
	header bool
}

func (m *Model) customTable(d *parser.Document, i int) {
	app := m.app
	font := metaSize(app)()
	var rows [][]tableCell
	var widths []float32
	for child := range d.Children(i) {
		rowBlock := d.Block(child)
		header := rowBlock.Header
		if rowBlock.Kind != parser.TableRow {
			continue
		}
		var row []tableCell
		col := 0
		for cell := range d.Children(child) {
			cb := d.Block(cell)
			if cb.Kind != parser.TableCell {
				continue
			}
			plain := parser.PlainText(d.Inlines(cell))
			textW := ui.ShapeText(plain, s.FontSize(font), 0).Width
			w := max(float32(64), textW+16)
			if col >= len(widths) {
				widths = append(widths, w)
			} else if w > widths[col] {
				widths[col] = w
			}
			row = append(row, tableCell{block: cell, text: plain, width: w, header: header})
			col++
		}
		rows = append(rows, row)
	}
	if len(rows) == 0 {
		return
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Overflow(s.ScrollX), s.Align(s.Start), s.MarginBottom(8),
	).Children(func() {
		ui.Column().Style(
			s.NoShrink(true), s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Overflow(s.Clip),
		).Children(func() {
			for r, row := range rows {
				rowCells := row
				rowIndex := r
				rowEl := ui.Row().Role(ui.RoleRow).Style(s.Align(s.Stretch))
				rowEl.Draw(func(p *ui.Painter, b ui.Rect) {
					if rowIndex > 0 {
						p.Fill(ui.Rect{X: b.X, Y: b.Y, W: b.W, H: 1}, app.Palette.Peek().Line, 0)
					}
				})
				rowEl.Children(func() {
					for col, cell := range rowCells {
						c := cell
						colIndex := col
						width := widths[col]
						box := ui.Column().Role(ui.RoleCell).Label(c.text).Style(
							s.Width(width), s.NoShrink(true), s.Padding(4, 8),
							s.Background(func() s.Color {
								if c.header {
									return app.Palette.Get().Inset
								}
								return s.Transparent
							}),
						)
						box.Draw(func(p *ui.Painter, b ui.Rect) {
							if colIndex < len(rowCells)-1 {
								p.Fill(ui.Rect{X: b.X + b.W - 1, Y: b.Y, W: 1, H: b.H}, app.Palette.Peek().Line, 0)
							}
						})
						box.Children(func() {
							text := func() { m.inlineRuns(d, d.Inlines(c.block), 0, len(d.Inlines(c.block)), inlineLook{strong: c.header}) }
							ui.RichText(text).Style(
								s.FontSize(metaSize(app)), s.LineHeight(1.5), s.Wrap(true), s.TextAlign(s.Start),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
						})
					}
				})
			}
		})
	})
}
