package usage

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

// ch is the width of one character of the page's monospace text.
func ch(app *state.App) float32 { return ui.Untrack(kit.Type(app).Meta) * 0.6 }

func tint(app *state.App, pick func(theme.Palette) s.Color) func() s.Color {
	return func() s.Color { return pick(app.Palette.Get()) }
}

func inkC(p theme.Palette) s.Color     { return p.Ink }
func mutedC(p theme.Palette) s.Color   { return p.Muted }
func subtleC(p theme.Palette) s.Color  { return p.Subtle }
func errorC(p theme.Palette) s.Color   { return p.Error }
func successC(p theme.Palette) s.Color { return p.Success }
func warningC(p theme.Palette) s.Color { return p.Warning }

func text(app *state.App, value string, color func(theme.Palette) s.Color) ui.Element {
	return ui.Text(value).Style(s.SingleLine(true), s.TextColor(tint(app, color)))
}

func heading(app *state.App, value string) ui.Element {
	return ui.Text(strings.ToUpper(value)).Style(
		s.FontWeight(s.Bold), s.LetterSpacing(1), s.SingleLine(true), s.TextColor(tint(app, mutedC)),
	)
}

// headRow is a section heading with whatever right puts at its far end.
func headRow(app *state.App, value string, right func()) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(4*ch(app)), s.GapY(4), s.Justify(s.SpaceBetween), s.Align(s.Center), s.Padding(0, 0, 8, 0)).Children(func() {
		heading(app, value)
		if right != nil {
			right()
		}
	})
}

func paragraph(app *state.App, value string, color func(theme.Palette) s.Color) ui.Element {
	return ui.Text(value).Style(s.Wrap(true), s.TextColor(tint(app, color)))
}

func note(app *state.App, value string) {
	paragraph(app, value, subtleC).Style(s.Margin(8, 0, 0, 0))
}

func ruleLine(app *state.App) {
	ui.Box().Style(
		s.Width(s.Fill), s.Height(1), s.Margin(16, 0), s.NoShrink(true),
		s.BorderWidth(1, 0, 0, 0), s.BorderStyle(s.Dashed),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
	)
}

var pendingWidths = [...]float32{60, 40, 50}

func pendingRows(app *state.App, rows int) {
	ui.Column().Style(s.Width(s.Fill)).Label(func() string { return i18nT("usage.loading") }).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Height(24), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(s.Percent(pendingWidths[i%len(pendingWidths)])), s.Height(12), s.Radius(6),
					s.Background(func() s.Color { return app.Palette.Get().Hover }),
				)
			})
		}
	})
}

func sectionError(app *state.App, message, key string, retry func()) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(12), s.GapY(8), s.Align(s.Center), s.Padding(12, 0)).Children(func() {
		paragraph(app, fill("usage.loadFailed", "error", message), errorC).Style(s.MinWidth(0), s.Shrink(1))
		kit.Button(app, kit.ButtonProps{Key: key, Label: func() string { return i18nT("usage.retry") }, OnClick: retry})
	})
}

// staleBlock holds a section, dimmed while it shows an old reading. One inside
// another does not dim twice.
func staleBlock(m *Model, stale bool, body func()) {
	dim := stale && !m.dimmed
	box := ui.Column().Style(s.Width(s.Fill))
	if dim {
		box.Style(s.Opacity(0.5), s.Blur(1.5))
	}
	box.Children(func() {
		was := m.dimmed
		m.dimmed = was || dim
		defer func() { m.dimmed = was }()
		body()
	})
}

// columns is the web's auto-fit grid: as many tracks of at least min characters
// as fit.
func columns(app *state.App, min, gapX, gapY float32, body func()) {
	ui.Box().Style(
		s.Width(s.Fill), s.Columns(s.RepeatAutoFit(s.Fr(1).Min(min*ch(app)))),
		s.GapX(gapX*ch(app)), s.GapY(gapY), s.Align(s.Start),
	).Children(body)
}

type figureSpec struct {
	Value string
	Label string
}

func figures(app *state.App, items []figureSpec) {
	columns(app, 16, 4, 12, func() {
		for _, item := range items {
			ui.Column().Children(func() {
				ui.Text(item.Value).Style(
					s.FontSize(kit.Type(app).Display), s.FontWeight(s.Bold), s.LineHeight(1.25), s.SingleLine(true),
					s.TextColor(tint(app, inkC)),
				)
				text(app, item.Label, mutedC)
			})
		}
	})
}

// leader is one line: a name, a dotted leader and what value puts after it.
func leader(app *state.App, name func(), value func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(ch(app)), s.Align(s.Center)).Children(func() {
		ui.Row().Style(s.MinWidth(0), s.Shrink(1), s.Gap(ch(app))).Children(name)
		ui.Box().Style(s.Grow(1), s.MinWidth(2*ch(app)), s.Height(10)).Draw(func(p *ui.Painter, r ui.Rect) {
			color := app.Palette.Peek().LineActive
			for x := r.X; x+1 <= r.X+r.W; x += 2 {
				p.Fill(ui.Rect{X: x, Y: r.Y + r.H - 1, W: 1, H: 1}, color, 0)
			}
		})
		ui.Row().Style(s.NoShrink(true)).Children(value)
	})
}

func usdColumn(app *state.App, value string) {
	ui.Text(value).Style(
		s.MinWidth(11*ch(app)), s.PaddingLeft(2*ch(app)), s.TextAlign(s.End), s.SingleLine(true),
		s.TextColor(tint(app, subtleC)),
	)
}

// pressable is a whole block that acts as a button.
func pressable(app *state.App, key, label string, onClick func(), body func()) {
	hovered := ui.NewSignal(false)
	ui.ButtonBase().Key(key).Label(label).OnClick(onClick).OnHover(hovered.Set).Style(
		s.Direction(s.Vertical), s.Align(s.Stretch), s.Justify(s.Start), s.Width(s.Fill),
		s.Padding(2, ch(app)), s.Radius(6), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(body)
}

func chevron(app *state.App, open bool) ui.Element {
	name := "chevron-right"
	if open {
		name = "chevron-down"
	}
	return icons.Icon(name).Style(s.Width(11), s.Height(11), s.NoShrink(true), s.TextColor(tint(app, subtleC)))
}

func swatch(app *state.App, tone int) {
	ui.Box().Style(s.Width(8), s.Height(8), s.NoShrink(true), s.Background(func() s.Color { return engineTone(app, tone) }))
}

func legendItem(app *state.App, tone int, label string) {
	ui.Row().Style(s.Gap(ch(app)), s.Align(s.Center)).Children(func() {
		swatch(app, tone)
		text(app, label, mutedC)
	})
}

func engineTone(app *state.App, i int) s.Color {
	pal := app.Palette.Get()
	tones := []s.Color{pal.Accent, pal.Info, pal.Merged, pal.Subtle}
	return tones[max(i, 0)%len(tones)]
}

type barPart struct {
	tone int
	size float64
}

// stackBar is one bar, width percent wide, split in proportion to its parts.
func stackBar(app *state.App, width float32, parts []barPart) {
	ui.Row().Style(s.Width(s.Percent(width)), s.MinWidth(2), s.Height(10), s.Gap(1), s.NoShrink(true)).Children(func() {
		for _, part := range parts {
			if part.size <= 0 {
				continue
			}
			ui.Box().Style(
				s.Grow(float32(part.size)), s.Basis(0), s.MinWidth(2), s.Height(10),
				s.Background(func() s.Color { return engineTone(app, part.tone) }),
			)
		}
	})
}
