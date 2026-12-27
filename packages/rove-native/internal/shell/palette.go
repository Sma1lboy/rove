package shell

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func commandPalette(app *state.App, reg *feature.Registry) {
	query := ui.NewSignal("")
	chosen := ui.NewSignal("")
	said := convsearch.For(app, "palette")
	held := ""
	var listView *ui.ListElement[paletteItem, string]
	matches := func() []paletteItem { return paletteEntries(app, reg, query.Get()) }
	selectable := func(items []paletteItem) []paletteItem {
		out := make([]paletteItem, 0, len(items))
		for _, it := range items {
			if it.selectable() {
				out = append(out, it)
			}
		}
		return out
	}
	ui.Watch(app.PaletteOpen.Get, func(open, _ bool) {
		if open {
			query.Set("")
			chosen.Set(firstSelectable(paletteEntries(app, reg, "")))
		} else {
			query.Set("")
			held = ""
			said.Reset()
		}
	})
	ui.Watch(query.Get, func(q, _ string) {
		if !app.PaletteOpen.Peek() {
			return
		}
		held = ""
		said.Run(q, "")
		list := paletteEntries(app, reg, q)
		chosen.Set(firstSelectable(list))
		if listView != nil {
			listView.ScrollTo(0, 0)
		}
	})
	ui.WatchFunc(func() struct{} {
		app.Tasks.Get()
		said.State.Get()
		return struct{}{}
	}, func(struct{}, struct{}) {
		if !app.PaletteOpen.Peek() {
			return
		}
		list := selectable(paletteEntries(app, reg, query.Peek()))
		valid := false
		for _, it := range list {
			if it.key == chosen.Peek() {
				valid = true
				break
			}
		}
		if !valid {
			if first := firstSelectable(list); first != "" {
				chosen.Set(first)
			}
		}
		if held != "" && held == query.Peek() && !said.Pending(held) {
			held = ""
			if hits := said.State.Peek().Hits(); len(hits) > 0 {
				app.PaletteOpen.Set(false)
				convsearch.Open(app, reg, hits[0])
			}
		}
	}, nil)
	pickItem := func(it paletteItem) {
		switch it.kind {
		case paletteSection, paletteNote:
			return
		case paletteHit:
			app.PaletteOpen.Set(false)
			convsearch.Open(app, reg, it.hit)
		case paletteTask:
			app.PaletteOpen.Set(false)
			app.Select(it.taskID)
		case palettePage:
			app.PaletteOpen.Set(false)
			app.Page.Set(it.pageID)
		case paletteCommand:
			app.PaletteOpen.Set(false)
			if cmd, ok := reg.Command(it.cmd.ID); ok {
				cmd.Run(app)
			}
		}
	}
	submit := func(key string) {
		q := query.Peek()
		if said.Pending(q) && (key == "" || strings.HasPrefix(key, "hit:") && said.State.Peek().Query != strings.TrimSpace(q)) {
			held = q
			return
		}
		if key == "" {
			return
		}
		for _, it := range paletteEntries(app, reg, q) {
			if it.key == key {
				pickItem(it)
				return
			}
		}
	}
	step := func(delta int) {
		items := selectable(paletteEntries(app, reg, query.Peek()))
		if len(items) == 0 {
			return
		}
		cur := chosen.Peek()
		idx := -1
		for i, it := range items {
			if it.key == cur {
				idx = i
				break
			}
		}
		if idx < 0 {
			idx = 0
			if delta < 0 {
				idx = len(items) - 1
			}
		} else {
			idx = (idx + delta) % len(items)
			if idx < 0 {
				idx += len(items)
			}
		}
		chosen.Set(items[idx].key)
		if listView != nil {
			listView.ScrollTo(idx, 0)
		}
	}
	sz := typeScale(app)
	size := ui.Current().Size()
	ui.DialogBase(app.PaletteOpen, func(backdrop, panel ui.Element) {
		backdrop.Style(
			s.Align(s.Center), s.Justify(s.Start), s.Padding(24),
			s.PaddingTop(func() float32 { return size.Peek().Height * 0.12 }),
			s.Background(s.RGBA(0, 0, 0, 0.4)),
		)
		panel.Label(func() string { return i18n.T("shell.cmdPalette") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(s.Percent(76)),
			s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("shell.paletteSearch") }).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.IconButton(app, kit.IconButtonProps{Key: "palette-close", Icon: "close", Label: func() string { return i18n.T("shell.close") },
				OnClick: func() { app.PaletteOpen.Set(false) }})
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			var input *ui.TextInputElement
			inputBox := ui.Box().Style(s.Width(s.Fill)).Children(func() {
				input = ui.TextInput(query)
				input.Placeholder(func() string { return i18n.T("shell.paletteInput") }).
					OnSubmit(func() { submit(chosen.Peek()) }).
					Style(
						s.Width(s.Fill), s.Height(32), s.Padding(0, 8), s.Radius(0),
						s.Background(s.Transparent),
						s.BorderWidth(0, 0, 1, 0),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Focused(s.BorderColor(s.Palette.Border)),
						s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				input.Label(func() string { return i18n.T("shell.paletteLabel") }).Key("palette-input")
				input.Role(ui.RoleComboBox).Focus()
				input.AutoComplete(ui.AutoCompleteList).HasPopup(ui.PopupListBox).Expanded(true)
			})
			inputBox.OnKey(func(k ui.KeyEvent) bool {
				if input != nil && input.Composing() {
					return false
				}
				if k.Mods != 0 {
					return false
				}
				switch k.Key {
				case ui.KeyDown:
					step(1)
				case ui.KeyUp:
					step(-1)
				case ui.KeyPageDown:
					step(8)
				case ui.KeyPageUp:
					step(-8)
				default:
					return false
				}
				return true
			})
			listView = ui.List(matches, func(it paletteItem) string { return it.key }, func(it paletteItem, row ui.ListRow) {
				if it.kind == paletteSection {
					row.Element().Label(it.title)
					top := float32(8)
					if it.first {
						top = 0
					}
					ui.Box().Style(s.Width(s.Fill), s.PaddingTop(top+4), s.PaddingBottom(2), s.PaddingLeft(8)).Children(func() {
						ui.Text(it.title).Style(
							s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
					return
				}
				if it.kind == paletteNote {
					row.Element().Label(it.title)
					ui.Box().Style(s.Width(s.Fill), s.Padding(4, 8)).Children(func() {
						convsearch.Note(app, it.title, it.failed)
					})
					return
				}
				hovered := ui.NewSignal(false)
				row.Element().OnClick(func() { pickItem(it) }).Label(it.title)
				ui.Effect(func() {
					if row.Selected() {
						input.ActiveDescendant(row.Element())
					}
				})
				fill := s.Background(func() s.Color {
					if !row.Selected() && !hovered.Get() {
						return s.Transparent
					}
					pal := app.Palette.Get()
					return pal.Sidebar.Mix(pal.Ink, 0.07)
				})
				if it.kind == paletteHit {
					ui.Box().Style(s.Width(s.Fill), s.Radius(8), s.Padding(8), fill).OnHover(hovered.Set).Children(func() {
						convsearch.Row(app, it.hit, it.query, false)
					})
					return
				}
				ui.Row().Style(
					s.Width(s.Fill), s.Height(33), s.Radius(8), s.Padding(0, 8), s.Gap(12), s.Align(s.Center), fill,
				).OnHover(hovered.Set).Children(func() {
					ui.Text(it.title).Style(
						s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					if it.subtitle != "" {
						ui.Text(it.subtitle).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
					ui.Box().Style(s.Grow(1))
					if it.meta != "" {
						ui.Text(it.meta).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
					if it.kind == paletteTask && !it.archived {
						paletteStatusDots(app, it.status)
					}
					if it.shortcut != "" {
						ui.Text(it.shortcut).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
			}).Select(chosen).RowLabel(func(it paletteItem) string { return it.title }).
				EstimatedRowHeight(33).
				RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
				Label(func() string { return i18n.T("shell.paletteLabel") }).
				Style(s.MaxHeight(func() float32 { return sz.Body() * 34.2 }), s.MinHeight(0), s.Width(s.Fill), s.Padding(4, 0, 4, 0))
			listView.Scrollbars(false)
			listView.Children(func() {
				ui.Text(func() string { return i18n.T("shell.paletteEmpty") }).Role(ui.RoleStatus).Style(
					s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Padding(4, 0),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			input.Controls(listView.Element)
			listView.KeepFocus()
			ui.Effect(func() {
				if chosen.Get() == "" {
					input.ActiveDescendant(ui.Element{})
				}
			})
			ui.Text(func() string { return i18n.T("shell.paletteHint") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}
