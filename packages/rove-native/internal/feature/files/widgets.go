package files

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/listparts"
	"rove-native/internal/state"
)

func errorInk(app *state.App) s.Color {
	p := app.Palette.Get()
	return p.Error.Mix(p.Ink, 0.15)
}

func searchField(app *state.App, sig *ui.Signal[string], key, labelKey, placeholderKey string, onFocus func(bool), onEscapeEmpty func() bool) ui.Element {
	text := func(key string) func() string { return func() string { return i18n.T(key) } }
	return listparts.SearchField(app, sig, key, text(labelKey), text(placeholderKey), text("files.clearSearch"), onFocus, onEscapeEmpty)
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
