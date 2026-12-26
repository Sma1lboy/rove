package shell

import (
	"cmp"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type paletteItem struct {
	cmd   feature.Command
	title string
}

func paletteItems(reg *feature.Registry) []paletteItem {
	cmds := reg.Commands()
	out := make([]paletteItem, 0, len(cmds))
	for _, cmd := range cmds {
		if cmd.ID == "shell.command-palette" {
			continue
		}
		title := cmd.ID
		if cmd.Title != nil {
			title = cmd.Title()
		}
		out = append(out, paletteItem{cmd: cmd, title: title})
	}
	return out
}

func matchPalette(reg *feature.Registry, query string) []paletteItem {
	items := paletteItems(reg)
	terms := strings.Fields(strings.ToLower(query))
	if len(terms) == 0 {
		return items
	}
	type scored struct {
		item  paletteItem
		score int
		at    int
	}
	hits := make([]scored, 0, len(items))
	for i, it := range items {
		total := 0
		ok := true
		for _, term := range terms {
			a, okA := scoreText(it.title, term)
			b, okB := scoreText(it.cmd.Keywords, term)
			if !okA && !okB {
				ok = false
				break
			}
			if !okA {
				a = b
			} else if okB && b > a {
				a = b
			}
			total += a
		}
		if ok {
			hits = append(hits, scored{item: it, score: total, at: i})
		}
	}
	slices.SortStableFunc(hits, func(a, b scored) int {
		if c := cmp.Compare(b.score, a.score); c != 0 {
			return c
		}
		return a.at - b.at
	})
	out := make([]paletteItem, len(hits))
	for i, h := range hits {
		out[i] = h.item
	}
	return out
}

func shortcutLabel(sc ui.KeyShortcut) string {
	if sc.IsZero() {
		return ""
	}
	if text := ui.ShortcutText(sc.Mods, sc.Key); text != "" {
		return text
	}
	glyph := keyGlyph(sc.Key)
	if glyph == "" {
		return ""
	}
	prefix := strings.TrimSuffix(ui.ShortcutText(sc.Mods, ui.KeyK), "K")
	return prefix + glyph
}

func keyGlyph(key ui.Key) string {
	switch key {
	case ui.KeyBracketLeft:
		return "["
	case ui.KeyBracketRight:
		return "]"
	case ui.KeyBackslash:
		return "\\"
	case ui.KeyBackquote:
		return "`"
	case ui.KeySemicolon:
		return ";"
	case ui.KeyQuote:
		return "'"
	}
	return ""
}

func scoreText(text, term string) (int, bool) {
	if term == "" {
		return 0, true
	}
	t := strings.ToLower(text)
	if t == term {
		return 1000, true
	}
	if strings.HasPrefix(t, term) {
		return 800, true
	}
	if at := strings.Index(t, term); at > 0 {
		return 600 - min(at, 100), true
	}
	query := []rune(term)
	j := 0
	for _, r := range t {
		if r == query[j] {
			j++
			if j == len(query) {
				return 100, true
			}
		}
	}
	return 0, false
}

func commandPalette(app *state.App, reg *feature.Registry) {
	query := ui.NewSignal("")
	chosen := ui.NewSignal("")
	var listView *ui.ListElement[paletteItem, string]
	matches := func() []paletteItem { return matchPalette(reg, query.Get()) }
	ui.Watch(app.PaletteOpen.Get, func(open, _ bool) {
		if open {
			query.Set("")
			list := matchPalette(reg, "")
			if len(list) > 0 {
				chosen.Set(list[0].cmd.ID)
			} else {
				chosen.Set("")
			}
		} else {
			query.Set("")
		}
	})
	ui.Watch(query.Get, func(q, _ string) {
		if !app.PaletteOpen.Peek() {
			return
		}
		list := matchPalette(reg, q)
		if len(list) == 0 {
			chosen.Set("")
			return
		}
		chosen.Set(list[0].cmd.ID)
		if listView != nil {
			listView.ScrollTo(0, 0)
		}
	})
	pick := func(id string) {
		if id == "" {
			return
		}
		app.PaletteOpen.Set(false)
		if cmd, ok := reg.Command(id); ok {
			cmd.Run(app)
		}
	}
	step := func(delta int) {
		items := matchPalette(reg, query.Peek())
		if len(items) == 0 {
			return
		}
		cur := chosen.Peek()
		idx := -1
		for i, it := range items {
			if it.cmd.ID == cur {
				idx = i
				break
			}
		}
		if idx < 0 {
			idx = 0
		} else {
			idx = min(max(idx+delta, 0), len(items)-1)
		}
		chosen.Set(items[idx].cmd.ID)
		if listView != nil {
			listView.ScrollTo(idx, 0)
		}
	}
	ui.Dialog(app.PaletteOpen, func(panel ui.Element) {
		panel.Label(func() string { return i18n.T("shell.cmdPalette") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(s.Percent(76)),
			s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("shell.cmdPalette") }).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			iconButton(app, "palette-close", "close",
				func() string { return i18n.T("shell.close") }, nil,
				func() { app.PaletteOpen.Set(false) })
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
			var input *ui.TextInputElement
			inputBox := ui.Box().Style(s.Width(s.Fill)).Children(func() {
				input = ui.TextInput(query)
				input.Placeholder(func() string { return i18n.T("shell.palettePlaceholder") }).
					OnSubmit(func() { pick(chosen.Peek()) }).
					Style(
						s.Width(s.Fill), s.Height(32), s.Padding(0, 8), s.Radius(0),
						s.Background(s.Transparent),
						s.BorderWidth(0, 0, 1, 0),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Focused(s.BorderColor(s.Palette.Border)),
						s.FontSize(13),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				input.Label(func() string { return i18n.T("shell.paletteLabel") }).Key("palette-input")
				input.Role(ui.RoleComboBox).Focus()
				input.AutoComplete(ui.AutoCompleteList).HasPopup(ui.PopupListBox).Expanded(true)
			})
			inputBox.OnKey(func(k ui.KeyEvent) bool {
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
			listView = ui.List(matches, func(it paletteItem) string { return it.cmd.ID }, func(it paletteItem, row ui.ListRow) {
				hovered := ui.NewSignal(false)
				row.Element().OnClick(func() { pick(it.cmd.ID) }).Label(it.title)
				ui.Effect(func() {
					if row.Selected() {
						input.ActiveDescendant(row.Element())
					}
				})
				ui.Row().Style(
					s.Width(s.Fill), s.Height(32), s.Radius(8), s.Padding(0, 8), s.Gap(16), s.Align(s.Center),
					s.Background(func() s.Color {
						if !row.Selected() && !hovered.Get() {
							return s.Transparent
						}
						pal := app.Palette.Get()
						return pal.Sidebar.Mix(pal.Ink, 0.07)
					}),
				).OnHover(hovered.Set).Children(func() {
					ui.Text(it.title).Style(
						s.FontSize(13), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					if label := shortcutLabel(it.cmd.Shortcut); label != "" {
						ui.Text(label).Style(
							s.Font("monospace"), s.FontSize(12),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
			}).Select(chosen).RowLabel(func(it paletteItem) string { return it.title }).
				RowHeight(32).
				RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
				Label(func() string { return i18n.T("shell.paletteLabel") }).
				Style(s.MaxHeight(444), s.MinHeight(0), s.Width(s.Fill), s.Padding(0), s.MarginY(8))
			listView.Children(func() {
				ui.Text(func() string { return i18n.T("shell.paletteEmpty") }).Role(ui.RoleStatus).Style(
					s.FontSize(13), s.Padding(4, 0),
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
		})
	})
}
