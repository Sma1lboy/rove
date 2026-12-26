package shell

import (
	"slices"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
	"rove-native/internal/theme"
)

func dialogFrame(app *state.App, backdrop, panel ui.Element) {
	size := ui.Current().Size()
	backdrop.Style(
		s.Align(s.Center), s.Justify(s.Start), s.Padding(0, 16),
		s.PaddingTop(func() float32 { return size.Get().Height * 0.12 }),
		s.Background(s.RGBA(10, 10, 9, 0.62)),
	)
	shadow := float32(0.6)
	if !app.Palette.Peek().Dark {
		shadow = 0.18
	}
	panel.Style(
		s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(func() float32 { return size.Get().Height * 0.76 }),
		s.Padding(24), s.Gap(16), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Shadow(s.BoxShadow{Y: 20, Blur: 56, Color: s.RGBA(0, 0, 0, shadow)}),
	)
}

func dialogHead(app *state.App, sz theme.TypeScale, titleKey, closeKey string, onClose func()) {
	ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Align(s.Center), s.Gap(12)).Children(func() {
		ui.Text(func() string { return i18n.T(titleKey) }).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.MinWidth(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		iconButton(app, closeKey, "close", func() string { return i18n.T("shell.close") }, nil, onClose)
	})
}

func inkText(app *state.App, text string, size func() float32) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(size), s.LineHeight(theme.BodyLineHeight),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func mutedText(app *state.App, text string, size func() float32) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(size), s.LineHeight(theme.BodyLineHeight),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func commandPalette(app *state.App, reg *feature.Registry) {
	ctx := ui.Current()
	visits := watchVisits(app)
	sz := typeScale(app)
	ui.DialogBase(app.PaletteOpen, func(backdrop, panel ui.Element) {
		surface := keys.Surface(app.PaletteSurface.Peek())
		query, chosen := ui.NewSignal(""), ui.NewSignal("")
		search := newConversationSearch(app)
		entries := ui.NewMemoFunc(func() []paletteItem {
			return paletteEntries(app, reg, surface, query.Get(), visits.Get(), search.state.Get())
		}, slices.Equal)
		var list *ui.ListElement[paletteItem, string]
		held := false
		waiting := func() bool {
			item, at := itemByKey(entries.Peek(), chosen.Peek())
			return searchPending(query.Peek(), search.state.Peek()) && (at < 0 || item.kind == paletteHit)
		}
		open := func(item paletteItem) { openPaletteItem(app, reg, ctx, surface, item) }
		submit := func() {
			if held = waiting(); held {
				return
			}
			if item, at := itemByKey(entries.Peek(), chosen.Peek()); at >= 0 {
				open(item)
			}
		}
		step := func(delta int) {
			items := entries.Peek()
			_, at := itemByKey(items, chosen.Peek())
			for range items {
				at = (at + delta + len(items)) % len(items)
				if items[at].kind.selectable() {
					chosen.Set(items[at].key)
					list.ScrollTo(at, 0)
					return
				}
			}
		}
		chosen.Set(firstSelectable(entries.Peek()))
		ui.Watch(query.Get, func(text, _ string) {
			held = false
			search.run(text)
			chosen.Set(firstSelectable(entries.Peek()))
			if list != nil {
				list.ScrollTo(0, 0)
			}
		})
		ui.WatchFunc(entries.Get, func(items, _ []paletteItem) {
			if _, at := itemByKey(items, chosen.Peek()); at < 0 {
				chosen.Set(firstSelectable(items))
			}
			if held && !waiting() {
				held = false
				for _, item := range items {
					if item.kind == paletteHit {
						open(item)
						return
					}
				}
			}
		}, nil)

		dialogFrame(app, backdrop, panel)
		panel.Label(func() string { return i18n.T("shell.paletteSearch") })
		dialogHead(app, sz, "shell.paletteSearch", "palette-close", func() { app.PaletteOpen.Set(false) })
		ui.Column().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1), s.Gap(12)).Children(func() {
			input := ui.TextInput(query)
			input.Placeholder(func() string { return i18n.T("shell.paletteInput") }).OnSubmit(submit).Style(
				s.Width(s.Fill), s.Height(func() float32 { return sz.Body()*theme.BodyLineHeight + 16 }), s.NoShrink(true),
				s.Padding(8), s.Radius(0), s.Background(s.Transparent), s.BorderWidth(0, 0, 1, 0),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Focused(s.BorderColor(s.Palette.Border)),
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			input.Label(func() string { return i18n.T("shell.paletteLabel") }).Key("palette-input")
			input.AutoComplete(ui.AutoCompleteList).HasPopup(ui.PopupListBox).Expanded(true).Role(ui.RoleComboBox).Focus()
			input.OnKey(func(k ui.KeyEvent) bool {
				if input.Composing() || k.Mods != 0 {
					return false
				}
				switch k.Key {
				case ui.KeyDown:
					step(1)
				case ui.KeyUp:
					step(-1)
				default:
					return false
				}
				return true
			})
			list = ui.List(entries, func(item paletteItem) string { return item.key }, func(item paletteItem, row ui.ListRow) {
				if !item.kind.selectable() {
					paletteText(app, sz, item)
					return
				}
				selected := func() bool { return chosen.Get() == item.key }
				el := row.Element().Role(ui.RoleOption).Checked(selected).Label(item.title)
				ui.Effect(func() {
					if selected() {
						input.ActiveDescendant(el)
					}
				})
				paletteRow(app, sz, item, selected).OnPointerMove(func(_, _ float32) {
					if chosen.Peek() != item.key {
						chosen.Set(item.key)
					}
				}).OnClick(func() { open(item) }).Key("palette:" + item.key)
			})
			list.EstimatedRowHeight(36).
				RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
				Label(func() string { return i18n.T("shell.paletteLabel") }).
				Style(s.MaxHeight(func() float32 { return sz.Body() * 34.2 }), s.MinHeight(0), s.Shrink(1), s.Width(s.Fill), s.Margin(8, 0), s.Padding(0))
			list.Role(ui.RoleListBox)
			list.Element.Scrollbars(false).KeepFocus()
			input.Controls(list.Element)
			ui.Effect(func() {
				if chosen.Get() == "" {
					input.ActiveDescendant(ui.Element{})
				}
			})
			mutedText(app, i18n.Peek("shell.paletteHint"), sz.Body).Style(s.NoShrink(true))
		})
	})
}

func paletteText(app *state.App, sz theme.TypeScale, item paletteItem) {
	switch item.kind {
	case paletteSection:
		top := float32(8)
		if item.first {
			top = 0
		}
		ui.Box().Style(s.Width(s.Fill), s.Padding(top, 8, 2, 8)).Role(ui.RoleHeading).Children(func() {
			mutedText(app, item.title, sz.Meta).Style(s.FontWeight(s.Medium), s.SingleLine(true))
		})
	case paletteEmpty:
		mutedText(app, item.title, sz.Body).Role(ui.RoleStatus)
	default:
		ui.Box().Style(s.Width(s.Fill), s.Padding(4, 8)).Role(ui.RoleStatus).Children(func() {
			text := mutedText(app, item.title, sz.Meta)
			if item.kind == paletteError {
				text.Style(s.TextColor(func() s.Color { return app.Palette.Get().Error }))
			}
		})
	}
}

func paletteRow(app *state.App, sz theme.TypeScale, item paletteItem, selected func() bool) ui.Element {
	return ui.Column().Style(
		s.Width(s.Fill), s.Radius(8), s.Padding(8), s.Gap(2), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if selected() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			inkText(app, item.title, sz.Body).Style(s.SingleLine(true), s.Grow(1), s.MinWidth(0))
			if item.meta != "" {
				mutedText(app, item.meta, sz.Meta).Style(s.SingleLine(true), s.NoShrink(true))
			}
			if item.dots {
				statusdots.View(app, ui.Current(), func() statusdots.Look { return item.look }, func() float64 { return item.since }, 11, 3, 1)
			}
		})
		if item.kind != paletteHit {
			return
		}
		if item.place != "" {
			mutedText(app, item.place, sz.Meta).Style(s.SingleLine(true), s.MinWidth(0))
		}
		mark := s.Of(s.Background(app.Palette.Get().Accent.Alpha(0.25)), s.TextColor(app.Palette.Get().Ink), s.Radius(2))
		ui.Spans(markedSpans(item.snippet, item.query, mark)).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
