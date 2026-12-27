package shell

import (
	"fmt"
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func helpOverlay(app *state.App, reg *feature.Registry, store *keys.Store) {
	sz := kit.Type(app)
	surface := keys.SurfaceNone
	ui.Watch(app.HelpOpen.Get, func(open, _ bool) {
		if open {
			surface = keys.CurrentSurface(app, reg)
		}
	})
	closeHelp := func() { app.HelpOpen.Set(false) }
	ui.DialogBase(app.HelpOpen, func(backdrop, panel ui.Element) {
		surface := surface
		query, filtering := ui.NewSignal(""), ui.NewSignal(false)
		var list *ui.ListElement[helpRow, string]
		size := ui.Current().Size()
		onKey := func(ev ui.KeyEvent) bool {
			if ev.Mods&^ui.Shift != 0 {
				return false
			}
			page := list.Bounds().H
			switch ev.Key {
			case ui.KeyUp:
				list.ScrollBy(-24)
			case ui.KeyDown:
				list.ScrollBy(24)
			case ui.KeyPageUp:
				list.ScrollBy(-page)
			case ui.KeyPageDown:
				list.ScrollBy(page)
			case ui.KeyHome:
				list.ScrollBy(-1e6)
			case ui.KeyEnd:
				list.ScrollBy(1e6)
			case ui.KeySlash:
				if filtering.Peek() {
					return false
				}
				if ev.Mods == ui.Shift {
					closeHelp()
				} else {
					filtering.Set(true)
				}
			default:
				return false
			}
			return true
		}
		dialogFrame(app, backdrop, panel)
		panel.Label(func() string { return i18n.T("shell.helpTitle") }).Focusable().FocusRing(false).OnKey(onKey)
		dialogHead(app, sz, "shell.helpTitle", "help-close", closeHelp)
		ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1), s.Gap(12)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Align(s.Start), s.Gap(16)).Children(func() {
				ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
					focused := i18n.Peek("shell.helpAll")
					if surface != keys.SurfaceNone {
						focused = fmt.Sprintf(i18n.Peek("shell.helpFocused"), scopeName(string(surface)))
					}
					mutedText(app, focused, sz.Body)
					mutedText(app, fmt.Sprintf(i18n.Peek("shell.helpGrammar"), keys.FormatChord(store.Snapshot().PrefixKey())), sz.Body)
				})
				ui.Column().Style(s.NoShrink(true), s.Align(s.End)).Children(func() {
					mutedText(app, i18n.Peek("shell.helpScroll"), sz.Meta).Style(s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
					hovered := ui.NewSignal(false)
					ui.Text(func() string { return i18n.T("shell.helpEsc") }).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Cursor(s.CursorPointer), s.Underline(hovered.Get),
						s.TextColor(func() s.Color { return app.Palette.Get().Accent.Mix(app.Palette.Get().Ink, 0.15) }),
					).OnHover(hovered.Set).OnClick(closeHelp).Key("help-esc").Role(ui.RoleButton)
				})
			})
			ui.Show(filtering, func() {
				input := ui.TextInput(query)
				input.Placeholder(func() string { return i18n.T("shell.helpSearch") }).Style(
					s.Width(s.Fill), s.Height(32), s.NoShrink(true), s.Padding(4, 12), s.Radius(8),
					s.Background(s.Transparent), s.BorderWidth(1),
					s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Focused(s.BorderColor(s.Palette.Accent)),
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				input.Label(func() string { return i18n.T("shell.helpSearch") }).Key("help-filter").OnKey(onKey)
				input.Focus()
			}, func() {
				mutedText(app, i18n.Peek("shell.helpFilter"), sz.Body).Style(s.NoShrink(true))
			})
			rows := ui.NewMemoFunc(func() []helpRow { return helpRows(app, reg, surface, query.Get()) }, slices.Equal)
			ui.Show(func() bool { return len(rows.Get()) == 0 }, func() {
				mutedText(app, i18n.Peek("shell.helpNoResults"), sz.Body).Role(ui.RoleStatus).Style(s.NoShrink(true))
			}, func() {})
			list = ui.List(rows, func(row helpRow) string { return row.key }, func(row helpRow, _ ui.ListRow) {
				helpRowView(app, sz, row)
			})
			list.EstimatedRowHeight(20).
				RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
				Style(s.MaxHeight(func() float32 { return size.Get().Height * 0.52 }), s.MinHeight(0), s.Shrink(1), s.Width(s.Fill), s.MarginTop(8), s.Padding(0))
			ui.Watch(query.Get, func(_, _ string) { list.ScrollBy(-1e6) })
		})
		panel.Focus()
	})
}

func helpRowView(app *state.App, sz theme.TypeScale, row helpRow) {
	if row.section {
		ui.Box().Style(s.Width(s.Fill), s.PaddingBottom(4)).Role(ui.RoleHeading).Children(func() {
			mutedText(app, row.title, sz.Meta).Style(s.FontWeight(s.Medium))
		})
		return
	}
	bottom := float32(1)
	if row.last {
		bottom = 9
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start), s.Padding(1, 0, bottom, 0)).Children(func() {
		inkText(app, row.cap, sz.Meta).Style(
			s.Font(theme.MonoFont), s.SingleLine(true), s.NoShrink(true),
			s.MinWidth(func() float32 { return sz.Mono() * 0.6 * 14 }),
		)
		inkText(app, row.title, sz.Meta).Style(s.Grow(1), s.Shrink(1), s.MinWidth(0))
		if row.alias != "" {
			mutedText(app, row.alias, sz.Meta).Style(s.Shrink(1), s.MinWidth(0))
		}
	})
}
