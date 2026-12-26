package newsession

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func shadowColor(app *state.App) s.Color {
	p := app.Palette.Peek()
	if p.Dark {
		return s.RGBA(0, 0, 0, 0.45)
	}
	return s.RGBA(0, 0, 0, 0.14)
}

func boxButton(el ui.Element, fn func()) ui.Element {
	return el.Focusable().Role(ui.RoleButton).OnClick(fn).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
			fn()
			return true
		}
		return false
	})
}

func popoverStyle(app *state.App, width float32) s.Attr {
	w := width
	if w <= 0 {
		w = 300
	}
	return s.Of(
		s.Width(func() s.Length { return s.Px(w) }),
		s.MaxWidth(s.Percent(92)),
		s.Padding(4), s.Gap(2), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Shadow(s.BoxShadow{Y: 8, Blur: 28, Color: shadowColor(app)}),
		s.Overflow(s.Clip),
	)
}

func chipTextStyle(app *state.App, active func() bool) s.Attr {
	return s.Of(
		s.FontSize(typeScale(app).Meta), s.SingleLine(true),
		s.TextColor(func() s.Color {
			if active != nil && active() {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Muted
		}),
	)
}

func chipButton(app *state.App, key string, label func() string, title func() string, active func() bool, onClick func(), children func()) ui.Element {
	hovered := ui.NewSignal(false)
	row := ui.Row().Key(key).Label(label).Tooltip(title).OnHover(hovered.Set)
	boxButton(row, onClick)
	on := func() bool { return hovered.Get() || (active != nil && active()) }
	row.Style(
		s.Height(28), s.Padding(0, 12), s.Radius(8), s.Gap(4), s.Align(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if on() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.Disabled(s.Cursor(s.CursorDefault)),
	).Children(children)
	return row
}

func iconAction(app *state.App, key, iconName string, label func() string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	row := ui.Box().Key(key).Label(label).Tooltip(label).OnHover(hovered.Set)
	boxButton(row, onClick)
	row.Style(
		s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		icon(iconName).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
	return row
}

func menuRow(app *state.App, key string, selected func() bool, label, detail string, disabled func() bool, onPick func()) ui.Element {
	hovered := ui.NewSignal(false)
	row := ui.Row().Key(key).Label(func() string {
		if label != "" && detail != "" {
			return label + " · " + detail
		}
		if detail != "" {
			return detail
		}
		return label
	}).KeepFocus()
	row.OnHover(hovered.Set)
	if disabled != nil {
		row.Disabled(disabled)
	}
	boxButton(row, onPick)
	row.Style(
		s.MinHeight(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
		s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if selected != nil && selected() {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
		s.Disabled(s.Opacity(0.45), s.Cursor(s.CursorDefault)),
	).Children(func() {
		if label != "" {
			ui.Text(label).Style(
				s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		if detail != "" {
			ui.Text(detail).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true),
				s.Grow(1), s.Shrink(1), s.TextAlign(s.End),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			icon("chevron-right").Style(
				s.Width(12), s.Height(12), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		if detail == "" && selected != nil && selected() {
			ui.Box().Style(s.Grow(1))
		}
		if selected != nil && selected() {
			icon("check").Style(
				s.Width(14), s.Height(14), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		}
	})
	return row
}

func cursorRow(row ui.Element, cursor *ui.Signal[int], idx, at int) {
	row.OnPointer(func(ev ui.PointerEvent) {
		if ev.Kind == ui.PointerMove {
			cursor.Set(idx)
		}
	}).Style(s.Dynamic(func() s.Attr {
		if at == idx {
			return s.Background(s.Palette.SurfaceHover)
		}
		return s.Attr{}
	}))
}

func valueRow(app *state.App, key, label, detail string, onPick func()) ui.Element {
	hovered := ui.NewSignal(false)
	row := ui.Row().Key(key).Label(func() string {
		if detail != "" {
			return label + " · " + detail
		}
		return label
	}).KeepFocus().OnHover(hovered.Set)
	boxButton(row, onPick)
	row.Style(
		s.MinHeight(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
		s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if detail != "" {
			ui.Text(detail).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1), s.Shrink(1), s.TextAlign(s.End),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
	return row
}

func menuHeading(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(
		s.Padding(8, 12, 4, 12), s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func menuBack(app *state.App, key string, label func() string, onClick func()) {
	back := ui.Row().Key(key).Label(label).KeepFocus()
	boxButton(back, onClick)
	back.Style(s.Width(s.Fill), s.Padding(6, 10), s.Radius(8), s.Gap(6), s.Align(s.Center),
		s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
		icon("chevron-left").Style(s.Width(14), s.Height(14),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func menuRule(app *state.App) ui.Element {
	return ui.Box().Style(
		s.Height(1), s.Width(s.Fill), s.Margin(4, 8),
		s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
	)
}

func textField(app *state.App, sig *ui.Signal[string], key string, label, placeholder func() string) *ui.TextInputElement {
	ti := ui.TextInput(sig)
	ti.Placeholder(placeholder)
	ti.Label(label)
	ti.Key(key)
	ti.Style(
		s.Width(s.Fill), s.Height(32), s.Padding(0, 10), s.Radius(8), s.FontSize(typeScale(app).Body),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.FocusWithin(s.BorderColor(s.Palette.Accent)),
	)
	return ti
}
