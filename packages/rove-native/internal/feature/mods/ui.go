package mods

import (
	"encoding/base64"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func cardStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(16), s.Gap(12), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func panelStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(12), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func card(app *state.App, children func()) ui.Element {
	return ui.Column().Style(cardStyle(app)).Children(children)
}

func titleText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func nameText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func bodyText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func noteText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func subtleText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func monoText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func errorLine(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Error }),
	)
}

func successLine(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Success }),
	)
}

func warningLine(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
	)
}

func button(app *state.App, key string, label func() string, tone kit.Tone, disabled func() bool, onClick func()) ui.Element {
	return kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: tone, Disabled: disabled, OnClick: onClick})
}

func openURLButton(app *state.App, key string, label func() string, href string) ui.Element {
	return button(app, key, label, kit.Neutral, nil, func() {
		if c := ui.Current(); c != nil && href != "" {
			c.OpenURL(href)
		}
	})
}

func statePill(app *state.App, text, tone string) ui.Element {
	sz := kit.Type(app)
	return ui.Box().Style(
		s.Padding(3, 8), s.Radius(999), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Text(text).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.1), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch tone {
				case "success":
					return p.Success
				case "warning":
					return p.Warning
				case "error":
					return p.Error
				default:
					return p.Muted
				}
			}),
		)
	})
}

func divider(app *state.App) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Padding(0, 2)).Children(func() {
		ui.Box().Style(
			s.Width(s.Fill), s.Height(1),
			s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
		)
	})
}

func confirmBlock(app *state.App, key, title, body, action string, busy bool, onConfirm, onCancel func()) ui.Element {
	sz := kit.Type(app)
	return ui.Column().Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(10), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		if title != "" {
			ui.Text(title).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		ui.Text(body).Style(
			s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			disabled := func() bool { return busy }
			button(app, key+":confirm", func() string { return action }, kit.Primary, disabled, onConfirm)
			button(app, key+":cancel", func() string { return i18n.T("mods.cancel") }, kit.Neutral, disabled, onCancel)
		})
	})
}

var (
	modIconMu    sync.Mutex
	modIconCache = map[string]*ui.SVG{}
)

func modIconSVG(icon string) *ui.SVG {
	const prefix = "data:image/svg+xml;base64,"
	trimmed := strings.TrimSpace(icon)
	if !strings.HasPrefix(trimmed, prefix) {
		return nil
	}
	modIconMu.Lock()
	if svg, ok := modIconCache[trimmed]; ok {
		modIconMu.Unlock()
		return svg
	}
	modIconMu.Unlock()
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(trimmed, prefix))
	if err != nil {
		return nil
	}
	svg, err := ui.ParseSVG(raw)
	if err != nil {
		return nil
	}
	modIconMu.Lock()
	modIconCache[trimmed] = svg
	modIconMu.Unlock()
	return svg
}

func modMark(app *state.App, name, icon, glyph string) ui.Element {
	sz := kit.Type(app)
	return ui.Box().Style(
		s.Width(38), s.Height(38), s.Radius(10), s.NoShrink(true),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		if svg := modIconSVG(icon); svg != nil {
			ui.Image(svg).Fit(ui.Contain).Style(
				s.Width(22), s.Height(22), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		if glyph != "" {
			icons.Icon(glyph).Style(
				s.Width(20), s.Height(20),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		trimmed := strings.TrimSpace(icon)
		if trimmed != "" && !strings.HasPrefix(trimmed, "data:") && !strings.Contains(trimmed, "/") && len([]rune(trimmed)) <= 4 {
			ui.Text(trimmed).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			return
		}
		ui.Text(monogram(name)).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func monogram(name string) string {
	fields := strings.FieldsFunc(name, func(r rune) bool {
		return r == ' ' || r == '.' || r == '_' || r == '-'
	})
	if len(fields) == 0 {
		return "?"
	}
	if strings.Contains(name, ".") && !strings.Contains(name, " ") {
		fields = fields[len(fields)-1:]
	}
	if len(fields) > 2 {
		fields = fields[:2]
	}
	var b strings.Builder
	for _, field := range fields {
		for _, r := range field {
			b.WriteString(strings.ToUpper(string(r)))
			break
		}
	}
	return b.String()
}
