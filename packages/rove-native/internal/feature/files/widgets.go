package files

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func errorInk(app *state.App) s.Color {
	p := app.Palette.Get()
	return p.Error.Mix(p.Ink, 0.15)
}

// searchField is rove-web's ToolbarSearch: 32px high, 12px sans, 16px
// magnifier at 12px, 12px clear mark at the end.
func searchField(app *state.App, sig *ui.Signal[string], key, labelKey, placeholderKey string, onFocus func(bool), onEscapeEmpty func() bool, extra ...func(ui.TextKey) bool) ui.Element {
	return searchInput(app, sig, key, labelKey, placeholderKey, onFocus, onEscapeEmpty, extra...).Element
}

func searchInput(app *state.App, sig *ui.Signal[string], key, labelKey, placeholderKey string, onFocus func(bool), onEscapeEmpty func() bool, extra ...func(ui.TextKey) bool) *ui.TextInputElement {
	sz := typeScale(app)
	input := ui.TextInput(sig)
	el := input.
		Placeholder(func() string { return i18n.T(placeholderKey) }).
		OnTextKey(func(k ui.TextKey) bool {
			if k.Key == ui.KeyEscape && k.Mods == 0 {
				if sig.Peek() != "" {
					sig.Set("")
					return true
				}
				if onEscapeEmpty != nil && onEscapeEmpty() {
					return true
				}
			}
			for _, fn := range extra {
				if fn(k) {
					return true
				}
			}
			return false
		}).
		Key(key).
		Label(func() string { return i18n.T(labelKey) }).
		Style(
			s.Width(s.Fill), s.Height(32), s.Padding(4, 28, 4, 32), s.Radius(8),
			s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(s.Transparent),
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
			s.FocusWithin(s.BorderColor(s.Palette.Accent)),
			s.Hover(s.BorderColor(s.Palette.BorderStrong)),
		)
	el.Children(func() {
		ui.Box().Style(
			s.Position(s.Absolute), s.Left(12), s.Top(0), s.Bottom(0), s.Width(16),
			s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
		).Children(func() {
			fileIcon("search").Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.Show(func() bool { return sig.Get() != "" }, func() {
			hovered := ui.NewSignal(false)
			ui.Box().Style(
				s.Position(s.Absolute), s.Right(8), s.Top(0), s.Bottom(0), s.Width(20),
				s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			).OnHover(hovered.Set).
				Role(ui.RoleButton).
				Label(func() string { return i18n.T("files.clearSearch") }).
				OnClick(func() { sig.Set("") }).
				Children(func() {
					fileIcon("close").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Subtle
					}))
				})
		})
	})
	if onFocus != nil {
		el.OnFocus(onFocus)
	}
	return input
}

func hoverRow(app *state.App, selected func() bool) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Row().Style(
		s.Width(s.Fill), s.Align(s.Center), s.Radius(8), s.Cursor(s.CursorPointer),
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
	).OnHover(hovered.Set)
}

// iconButton is rove-web's iconButton({small: true}): a 28px round clear
// button with a 14px icon in subtle ink.
func iconButton(app *state.App, iconName, labelKey, key string, onclick func()) ui.Element {
	hovered := ui.NewSignal(false)
	btn := ui.ButtonBase().
		Key(key).
		Label(func() string { return i18n.T(labelKey) }).
		Tooltip(func() string { return i18n.T(labelKey) }).
		OnHover(hovered.Set).
		OnClick(onclick).
		Style(
			s.Width(28), s.Height(28), s.Radius(999), s.NoShrink(true),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		)
	btn.Children(func() {
		fileIcon(iconName).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Ink
			}
			return app.Palette.Get().Subtle
		}))
	})
	return btn
}

func controlAttrs(app *state.App, height, padX float32) []s.Attr {
	sz := typeScale(app)
	return []s.Attr{
		s.Height(height), s.Padding(4, padX), s.Radius(8), s.NoShrink(true),
		s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(1.2),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Hover(
			s.Background(s.Palette.SurfacePressed),
			s.BorderColor(s.Palette.BorderStrong),
		),
		s.Pressed(s.Background(s.Palette.SurfacePressed)),
	}
}

// controlButtonAttrs is the toolbar's picker/toggle control: a neutral
// control with an inline chevron.
func controlButtonAttrs(app *state.App, padX float32) []s.Attr {
	return append(controlAttrs(app, 32, padX),
		s.Direction(s.Horizontal), s.Align(s.Center), s.Gap(6),
		s.Cursor(s.CursorPointer),
	)
}

// neutralButton is rove-web's Button, neutral tone: control fill, line
// border, 12px medium sans. large is size lg (32px high, 16px sides).
func neutralButton(app *state.App, label func() string, key string, onclick func(), large bool) ui.Element {
	height, padX := float32(28), float32(12)
	if large {
		height, padX = 32, 16
	}
	return ui.Button(label).
		Key(key).
		OnClick(onclick).
		Style(controlAttrs(app, height, padX)...)
}

// pendingRows is rove-web's Pending skeleton: 12px bars in accent (hover)
// wash, 60/40/50% wide, inside 28/24/20px rows.
func pendingRows(app *state.App, rows int, rowH, top, right, bottom, left float32) ui.Element {
	widths := [3]float32{60, 40, 50}
	return ui.Column().
		Role(ui.RoleStatus).
		Label(func() string { return i18n.T("files.loading") }).
		Style(s.Width(s.Fill), s.Padding(top, right, bottom, left)).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Height(rowH), s.Width(s.Fill), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Height(12), s.Width(s.Percent(widths[i%3])), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Hover }),
				)
			})
		}
	})
}

// placeholderLine is rove-web's PLACEHOLDER_LINE: 12px sans subtle with
// 12px vertical and 8px horizontal room.
func placeholderLine(app *state.App, msg func() string) ui.Element {
	sz := typeScale(app)
	return ui.Text(msg).Selectable().Style(
		s.Width(s.Fill), s.Padding(12, 8), s.FontSize(sz.Meta), s.LineHeight(1.5),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

// hintRow is rove-web's PANE_HINT: a 12px subtle sans line inset under
// a pane's lead.
func hintRow(app *state.App, msg func() string) ui.Element {
	sz := typeScale(app)
	return ui.Text(msg).Style(
		s.Width(s.Fill), s.Padding(4, 7, 4, 30), s.FontSize(sz.Meta),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

// errorRow is rove-web's ErrorLine (85% destructive, 15% ink), with the
// neutral Retry button SectionPending puts beside it.
func errorRow(app *state.App, msg func() string, retry func(), key string, top, right, bottom, left float32, showRetry bool) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(
		s.Width(s.Fill), s.Padding(top, right, bottom, left), s.Gap(12), s.Align(s.Center),
	).Children(func() {
		ui.Text(msg).Selectable().Style(
			s.FontSize(sz.Meta), s.LineHeight(1.5), s.Grow(1),
			s.TextColor(func() s.Color { return errorInk(app) }),
		)
		if showRetry {
			neutralButton(app, func() string { return i18n.T("files.retry") }, key, retry, false)
		}
	})
}

// factLine is one rove-web DiffToolbar FACT: a middot in an 18px column
// followed by 12px muted text. The first fact drops the column, as the
// toolbar's -ml-4.5 does.
func factLine(app *state.App, first bool, text func() string) ui.Element {
	sz := typeScale(app)
	return ui.Row().Style(s.Align(s.Center)).Children(func() {
		if !first {
			ui.Box().Style(s.Width(18), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Text("·").Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			})
		}
		ui.Text(text).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func couldNotRead(app *state.App, err string) string {
	return fmt.Sprintf(i18n.T("files.couldNotRead"), err)
}
