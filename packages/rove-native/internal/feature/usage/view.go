package usage

import (
	"fmt"
	"math"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func i18nP(key string) string { return i18n.Peek(key) }

func i18nT(key string) string { return i18n.T(key) }

func View(app *state.App, reg *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if app.Page.Peek() == "usage" {
		go m.ReloadAll()
		m.StartPoll()
	}
	ui.Shortcut(0, ui.KeyEscape, func() {
		if !app.PaletteOpen.Peek() && !app.HelpOpen.Peek() {
			app.Page.Set("")
		}
	})
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = m.Tab.Get()
		_ = m.Folds.Get()
		_ = m.Engines.Get()
		_ = app.Tasks.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			usageHeader(app, m)
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(960), s.Padding(18, 24, 32, 24), s.Gap(12),
				).Children(func() {
					if m.Tab.Get() == "stats" {
						statsSection(app, m)
					} else {
						receiptSection(app, m)
					}
				})
			})
		})
	})
}

func usageHeader(app *state.App, m *Model) {
	tab := m.Tab.Get()
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(10), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18nT("usage.title") }).Style(
			s.FontSize(typeScale(app).Display), s.FontWeight(s.Bold), s.Grow(1), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Row().Style(
			s.Radius(8), s.Padding(2), s.Gap(2),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Label(func() string { return i18nT("usage.view") }).Children(func() {
			for _, id := range []string{"receipt", "stats"} {
				key := "usage-tab:" + id
				active := tab == id
				pick := id
				labelKey := "usage.tabReceipt"
				if id == "stats" {
					labelKey = "usage.tabStats"
				}
				segButton(app, key, labelKey, active, func() { m.SetTab(pick) })
			}
		})
	})
}

func segButton(app *state.App, key, labelKey string, active bool, onClick func()) {
	ui.Box().Style(
		s.Padding(5, 12), s.Radius(6), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if active {
				return app.Palette.Get().Accent
			}
			return s.Transparent
		}),
	).OnClick(onClick).Key(key).Role(ui.RoleButton).
		Label(func() string { return i18nT(labelKey) }).Children(func() {
		ui.Text(func() string { return i18nT(labelKey) }).Style(
			s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				if active {
					return app.Palette.Get().Paper
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func sectionHeading(app *state.App, text string) {
	ui.Text(func() string { return text }).Style(
		s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true), s.Padding(4, 0, 2, 0),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func sectionTitle(app *state.App, text string) {
	sectionHeading(app, text)
}

func chevronIcon(app *state.App, open bool, size float32) ui.Element {
	name := "chevron-right"
	if open {
		name = "chevron-down"
	}
	return icons.Icon(name).Style(
		s.Width(size), s.Height(size), s.NoShrink(true),
		s.TextColor(app.Palette.Get().Muted),
	)
}

func note(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(typeScale(app).Meta), s.Wrap(true), s.LineHeight(1.45),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func ruleLine(app *state.App) {
	ui.Box().Style(
		s.Width(s.Fill), s.Height(1),
		s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
	)
}

func pendingRows(app *state.App, rows int, height float32) {
	if rows <= 0 {
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(4, 0)).Label(func() string { return i18nT("usage.loading") }).Children(func() {
		for i := range rows {
			w := float32(1)
			if i%3 == 1 {
				w = 0.72
			} else if i%3 == 2 {
				w = 0.54
			}
			ui.Box().Style(
				s.Width(s.Percent(w*100)), s.Height(height), s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			)
		}
	})
}

func sectionError(app *state.App, m *Model, text, key string, retry func()) {
	ui.Row().Style(
		s.Width(s.Fill), s.Gap(10), s.Align(s.Center), s.Padding(8, 10), s.Radius(8),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(func() string { return text }).Style(
			s.FontSize(typeScale(app).Meta), s.Grow(1), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		linkButton(app, key, func() string { return i18nT("usage.retry") }, retry, app.Palette.Get().Accent)
	})
}

func linkButton(app *state.App, key string, label func() string, onClick func(), color s.Color) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(2, 4), s.Radius(4), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return color }),
		)
	})
}

type figureSpec struct {
	Value string
	Label string
}

func figures(app *state.App, items []figureSpec) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(28), s.Wrap(true), s.Align(s.Start)).Children(func() {
		for _, item := range items {
			it := item
			ui.Column().Style(s.Gap(1)).Children(func() {
				ui.Text(it.Value).Style(
					s.FontSize(func() float32 { return typeScale(app).Display() * 1.3 }), s.FontWeight(s.Bold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(it.Label).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
		}
	})
}

func compactTokens(n float64) string {
	if n < 1000 {
		return fmt.Sprintf("%.0f", n)
	}
	if n < 1_000_000 {
		dec := 0
		if n < 10_000 {
			dec = 1
		}
		s := fmt.Sprintf("%.*f", dec, n/1000)
		s = strings.TrimSuffix(s, ".0")
		return s + "k"
	}
	if n < 1_000_000_000 {
		dec := 0
		if n < 10_000_000 {
			dec = 1
		}
		s := fmt.Sprintf("%.*f", dec, n/1_000_000)
		s = strings.TrimSuffix(s, ".0")
		return s + "M"
	}
	dec := 1
	if n < 10_000_000_000 {
		dec = 2
	}
	s := fmt.Sprintf("%.*f", dec, n/1_000_000_000)
	s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
	return s + "B"
}

func usdText(n float64) string {
	neg := n < 0
	if neg {
		n = -n
	}
	var body string
	if n < 100 {
		body = fmt.Sprintf("%.2f", n)
	} else {
		body = fmt.Sprintf("%.0f", n)
	}
	intPart := body
	frac := ""
	if i := strings.IndexByte(body, '.'); i >= 0 {
		intPart, frac = body[:i], body[i:]
	}
	var out []byte
	start := len(intPart) % 3
	if start > 0 {
		out = append(out, intPart[:start]...)
		if start < len(intPart) {
			out = append(out, ',')
		}
	}
	for i := start; i < len(intPart); i += 3 {
		out = append(out, intPart[i:i+3]...)
		if i+3 < len(intPart) {
			out = append(out, ',')
		}
	}
	sign := ""
	if neg {
		sign = "-"
	}
	return sign + "$" + string(out) + frac
}

func sumUsd(usd, unpriced float64) string {
	if unpriced <= 0 {
		return usdText(usd)
	}
	if usd > 0 {
		return "≥" + usdText(usd)
	}
	return "—"
}

var _ = math.Round
