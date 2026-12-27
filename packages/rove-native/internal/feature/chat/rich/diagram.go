package rich

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
)

func (v *View) diagramCard(d *diagramData, live bool) {
	v.frame("diagram", func() {
		title := ""
		if d != nil {
			title = d.title
		}
		v.head(title, "", live, "chatrich.cardDiagram", nil)
		if d == nil {
			return
		}
		body := ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(8), s.Padding(8, 0, 0, 0))
		width := body.Size()
		body.Children(func() {
			for i, l := range d.layers {
				if i > 0 && d.arrows {
					ui.Text("↓").Style(s.AlignSelf(s.Center), s.FontSize(v.size().Body), s.TextColor(v.color(subtle)))
				}
				if l.items != nil {
					v.group(l.items, width)
					continue
				}
				box := ui.Column().Style(s.Width(s.Fill), s.Padding(8, 12), s.Radius(8), s.Align(s.Center))
				box.Style(s.Background(v.color(func(p theme.Palette) s.Color {
					if i == 0 {
						return p.AccentSoft
					}
					return p.Paper
				})))
				box.Children(func() { v.diagramBox(l.box, s.Center) })
			}
		})
	})
}

// group lays items in one to four columns, by the room the card has.
func (v *View) group(items []textBox, width ui.Reader[ui.Size]) {
	ui.Dynamic(func() {
		cols := 2
		switch w := width.Get().Width; {
		case w == 0:
		case w < 320:
			cols = 1
		case w >= 608:
			cols = 4
		case w >= 448:
			cols = 3
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Padding(4, 0)).Children(func() {
			for from := 0; from < len(items); from += cols {
				ui.Row().Style(s.Width(s.Fill), s.Gap(16), s.Align(s.Start)).Children(func() {
					for i := from; i < from+cols; i++ {
						ui.Column().Style(s.Grow(1), s.Width(0), s.MinWidth(0)).Children(func() {
							if i < len(items) {
								v.diagramBox(items[i], s.Start)
							}
						})
					}
				})
			}
		})
	})
}

func (v *View) diagramBox(b textBox, align s.Alignment) {
	sz := v.size()
	if b.title != "" {
		ui.Text(b.title).Selectable().Style(s.Width(s.Fill), s.TextAlign(align), s.Wrap(true), s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.TextColor(v.color(ink)))
	}
	if b.text != "" {
		ui.Text(b.text).Selectable().Style(s.Width(s.Fill), s.TextAlign(align), s.Wrap(true), s.MarginTop(2), s.FontSize(sz.Body), s.TextColor(v.color(subtle)))
	}
}
