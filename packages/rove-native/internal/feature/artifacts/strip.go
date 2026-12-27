package artifacts

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func markedSpans(text, query string, base, mark s.Color) []ui.Span {
	wanted := strings.ToLower(strings.TrimSpace(query))
	lower := strings.ToLower(text)
	if wanted == "" || len(lower) != len(text) || !strings.Contains(lower, wanted) {
		return []ui.Span{{Text: text, Style: s.TextColor(base)}}
	}
	var out []ui.Span
	from := 0
	for {
		at := strings.Index(lower[from:], wanted)
		if at < 0 {
			break
		}
		at += from
		if at > from {
			out = append(out, ui.Span{Text: text[from:at], Style: s.TextColor(base)})
		}
		out = append(out, ui.Span{
			Text:  text[at : at+len(wanted)],
			Style: s.Of(s.TextColor(base), s.Background(mark), s.Radius(2)),
		})
		from = at + len(wanted)
	}
	if from < len(text) {
		out = append(out, ui.Span{Text: text[from:], Style: s.TextColor(base)})
	}
	return out
}

func copyToClipboard(ctx *ui.Context, text string) {
	if ctx == nil {
		return
	}
	ctx.WriteClipboard(text)
}

func valueStrip(app *state.App, ctx *ui.Context, label func() string, body func() string, copyPath bool, onClose func()) ui.Element {
	sz := kit.Type(app)
	return ui.Column().Style(
		s.Width(s.Fill), s.NoShrink(true), s.MaxHeight(s.Percent(40)),
		s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Padding(0, 6, 0, 12), s.Gap(4), s.Align(s.Center)).Children(func() {
			ui.Text(label).Tooltip(label).Selectable().Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if copyPath {
				ui.Button(func() string { return tr("dataView.copyPath") }).Key("value-strip-copy-path").
					OnClick(func() { copyToClipboard(ctx, label()) }).
					Style(linkButtonStyle(app, sz)...)
			}
			kit.IconButton(app, kit.IconButtonProps{Key: "value-strip-close", Icon: "close", IconSize: 14, Label: func() string { return tr("dataView.close") }, OnClick: onClose})
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0)).Children(func() {
			ui.Text(func() string {
				raw := body()
				if raw == "" {
					return tr("dataView.emptyCell")
				}
				return raw
			}).Selectable().Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.5),
				s.Width(s.Fill), s.Padding(0, 12, 8, 12), s.Wrap(true),
				s.TextColor(func() s.Color {
					if body() == "" {
						return app.Palette.Get().Subtle
					}
					return app.Palette.Get().Ink
				}),
			)
		})
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 12, 8, 12)).Children(func() {
			ui.Button(func() string { return tr("dataView.copyValue") }).Key("value-strip-copy").
				OnClick(func() { copyToClipboard(ctx, body()) }).
				Style(buttonStyle(app, 24)...)
		})
	})
}
