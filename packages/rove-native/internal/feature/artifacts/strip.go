package artifacts

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const mostValueShown = 100_000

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

// copyButton writes text() to the clipboard and shows a check for a moment.
func copyButton(app *state.App, ctx *ui.Context, key, label string, text func() string, withLabel bool) ui.Element {
	sz := typeScale(app)
	done := ui.NewSignal(false)
	hovered := ui.NewSignal(false)
	name := func() string { return tr(label) }
	btn := ui.ButtonBase().Key(key).Role(ui.RoleButton).Label(name).Tooltip(name).
		OnHover(hovered.Set).
		OnClick(func() {
			if ctx == nil {
				return
			}
			ctx.WriteClipboard(text())
			done.Set(true)
			ctx.After(1500*time.Millisecond, func() { done.Set(false) })
		}).
		Style(
			s.Height(24), s.Gap(4), s.Padding(0, 6), s.Radius(6), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		)
	ink := func() s.Color { return app.Palette.Get().Muted }
	btn.Children(func() {
		ui.Show(done.Get, func() {
			icons.Icon("check").Style(s.Width(14), s.Height(14), s.TextColor(ink))
		}, func() {
			icons.Icon("copy").Style(s.Width(14), s.Height(14), s.TextColor(ink))
		})
		if withLabel {
			ui.Text(name).Style(s.FontSize(sz.Meta), s.TextColor(ink))
		}
	})
	return btn
}

type stripProps struct {
	label    string
	body     *string // nil for a branch: there is only the value to copy
	value    func() string
	copyPath bool
	close    func()
}

func valueStrip(app *state.App, ctx *ui.Context, p stripProps) {
	sz := typeScale(app)
	ui.Column().Label(p.label).Style(
		s.Width(s.Fill), s.NoShrink(true), s.MaxHeight(s.Percent(40)),
		s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(2, 4, 2, 12), s.Gap(2), s.Align(s.Center)).Children(func() {
			ui.Text(p.label).Tooltip(p.label).Selectable().Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if p.copyPath {
				copyButton(app, ctx, "value-strip-copy-path", "dataView.copyPath", func() string { return p.label }, false)
			}
			iconButton(app, "close", "dataView.close", "value-strip-close", p.close)
		})
		if p.body != nil {
			body := *p.body
			if len(body) > mostValueShown {
				body = strings.ToValidUTF8(body[:mostValueShown], "")
			}
			ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0)).Children(func() {
				shown := body
				if shown == "" {
					shown = tr("dataView.emptyCell")
				}
				ui.Text(shown).Selectable().Style(
					s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.5),
					s.Width(s.Fill), s.Padding(0, 12, 8, 12), s.Wrap(true),
					s.TextColor(func() s.Color {
						if body == "" {
							return app.Palette.Get().Subtle
						}
						return app.Palette.Get().Ink
					}),
				)
			})
		}
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 6, 8, 6)).Children(func() {
			copyButton(app, ctx, "value-strip-copy", "dataView.copyValue", p.value, true)
		})
	})
}
