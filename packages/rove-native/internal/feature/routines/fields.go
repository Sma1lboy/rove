package routines

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

func chipPill(app *state.App, key string, label func() string, active bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(28), s.Padding(0, 10), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.Accent
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Accent
				}
				return p.Muted
			}),
		)
	})
}

func fieldLabel(app *state.App, text string) {
	ui.Text(text).Style(
		s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func rTextInput(app *state.App, sig *ui.Signal[string], key, label, placeholder string, onEnter, onChange func()) ui.Element {
	el := ui.TextInput(sig)
	el.Placeholder(func() string { return placeholder }).MaxLength(4000)
	if onEnter != nil {
		el.OnSubmit(onEnter)
	}
	if onChange != nil {
		el.OnChange(onChange)
	}
	return el.Style(
		s.Width(s.Fill), s.Height(34), s.Padding(0, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(kit.Type(app).Body), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	).Key(key).Label(func() string { return label })
}

func rTextArea(app *state.App, sig *ui.Signal[string], key, label, placeholder string, minH, maxH float32, onChange func()) ui.Element {
	el := ui.TextArea(sig)
	el.Lines(3, 8).Placeholder(func() string { return placeholder })
	if onChange != nil {
		el.OnChange(onChange)
	}
	return el.Style(
		s.Width(s.Fill), s.MinHeight(minH), s.MaxHeight(maxH), s.Padding(8, 10), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Focused(s.BorderColor(s.Palette.Focus)),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.FontSize(kit.Type(app).Body), s.LineHeight(1.45), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
	).Key(key).Label(func() string { return label })
}
