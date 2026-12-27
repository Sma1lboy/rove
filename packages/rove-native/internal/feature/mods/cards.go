package mods

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type modCardProps struct {
	Key, Name, Meta, Desc string
	Icon, Glyph           string
	Action                func() // at the head's right
}

// panelAttr is rove-web's outlined panel.
func panelAttr(app *state.App, padding float32) s.Attr {
	return s.Of(
		s.Padding(padding), s.Radius(12), s.BorderWidth(1),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
}

func cardHead(app *state.App, p modCardProps) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		modMark(app, p.Name, p.Icon, p.Glyph)
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			nameText(app, p.Name)
			if p.Meta != "" {
				ui.Text(p.Meta).Style(
					s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if p.Action != nil {
			p.Action()
		}
	})
}

func clamped(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.MaxLines(2),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func modCard(app *state.App, p modCardProps) {
	ui.Column().Style(panelAttr(app, 16), s.Gap(8), s.MinWidth(0)).Key(p.Key).Children(func() {
		cardHead(app, p)
		clamped(app, p.Desc)
	})
}

func grid(children func()) {
	ui.Box().Style(s.Width(s.Fill), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(272))), s.Gap(12)).Children(children)
}

func group(app *state.App, label string, children func()) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Text(label).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		children()
	})
}

// failedLine is a section that could not be read, with its retry.
func failedLine(app *state.App, key, message string, retry func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
		kit.ErrorLine(app, tf("mods.loadFailed", "error", message))
		button(app, key, func() string { return i18n.T("mods.retry") }, kit.Neutral, nil, retry)
	})
}

func titleText(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(kit.Type(app).Title), s.FontWeight(s.Semibold), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}
