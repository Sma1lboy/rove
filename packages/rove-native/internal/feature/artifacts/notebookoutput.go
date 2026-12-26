package artifacts

import (
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
)

const (
	outputFirstShown = 100_000
	outputMaxHeight  = 420
)

func ansiInk(p theme.Palette, n int) s.Color {
	return []s.Color{p.Muted, p.Error, p.Success, p.Warning, p.SyntaxFunction, p.SyntaxKeyword, p.SyntaxType, p.Ink}[n%8]
}

func ansiFill(p theme.Palette, n int) s.Color {
	switch n % 8 {
	case 0:
		return p.Inset
	case 7:
		return p.Hover
	}
	return ansiInk(p, n).Alpha(0.25)
}

func ansiSpans(p theme.Palette, text string) []ui.Span {
	var out []ui.Span
	for _, piece := range ansiPieces(text) {
		var attrs []s.Attr
		if c := piece.ink; c.rgb {
			attrs = append(attrs, s.TextColor(s.RGB(c.r, c.g, c.b).Mix(p.Ink, 0.35)))
		} else if c.set {
			attrs = append(attrs, s.TextColor(ansiInk(p, c.n)))
		}
		if c := piece.fill; c.rgb {
			attrs = append(attrs, s.Background(s.RGB(c.r, c.g, c.b).Alpha(0.3)))
		} else if c.set {
			attrs = append(attrs, s.Background(ansiFill(p, c.n)))
		}
		if piece.bold {
			attrs = append(attrs, s.FontWeight(s.Semibold))
		}
		if piece.italic {
			attrs = append(attrs, s.Italic(true))
		}
		if piece.underline {
			attrs = append(attrs, s.Underline(true))
		}
		span := ui.Span{Text: piece.text}
		if len(attrs) > 0 {
			span.Style = s.Of(attrs...)
		}
		out = append(out, span)
	}
	return out
}

func (v *notebookView) renderText(out nbOutput, at string) {
	app := v.app
	sz := typeScale(app)
	all := v.showAll[at]
	if all == nil {
		all = ui.NewSignal(false)
		v.showAll[at] = all
	}
	box := ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Align(s.Start))
	if out.isError {
		box.Style(s.BorderWidth(0, 0, 0, 2), s.PaddingLeft(8),
			s.BorderColor(func() s.Color { return app.Palette.Get().Error.Alpha(0.6) }))
	}
	box.Children(func() {
		ui.DynamicOn(all.Get, func(whole bool) {
			text := out.text
			cut := !whole && len(text) > outputFirstShown
			if cut {
				n := outputFirstShown
				for n > 0 && !utf8.RuneStart(text[n]) {
					n--
				}
				text = text[:n]
			}
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(outputMaxHeight)).Children(func() {
				ui.RichText(func() { ui.Spans(ansiSpans(app.Palette.Peek(), text)) }).Selectable().Style(
					s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.45), s.Width(s.Fill), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			if cut {
				ui.Button(func() string { return fill(tr("notebook.showAll"), "size", sizeText(int64(len(out.text)))) }).
					Key("notebook-show-all:" + at).OnClick(func() { all.Set(true) }).
					Style(linkButtonStyle(app, sz)...)
			}
		})
	})
}
