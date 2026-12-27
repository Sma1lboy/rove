package mods

import (
	"encoding/base64"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func nameText(app *state.App, text string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func button(app *state.App, key string, label func() string, tone kit.Tone, disabled func() bool, onClick func()) ui.Element {
	return kit.Button(app, kit.ButtonProps{Key: key, Label: label, Tone: tone, Disabled: disabled, OnClick: onClick})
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
		s.Width(32), s.Height(32), s.Radius(8), s.NoShrink(true),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		if svg := modIconSVG(icon); svg != nil {
			ui.Image(svg).Fit(ui.Contain).Style(
				s.Width(32), s.Height(32), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			return
		}
		if glyph != "" {
			icons.Icon(glyph).Style(
				s.Width(20), s.Height(20),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			return
		}
		trimmed := strings.TrimSpace(icon)
		if trimmed != "" && !strings.HasPrefix(trimmed, "data:") && !strings.Contains(trimmed, "/") && len([]rune(trimmed)) <= 4 {
			ui.Text(trimmed).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.Font(theme.MonoFont),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			return
		}
		ui.Text(monogram(name)).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.Font(theme.MonoFont), s.SingleLine(true),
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
