package shell

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type helpRow struct {
	key   string
	kind  string
	title string
	cap   string
	desc  string
	alias string
}

func bindingDesc(app *state.App, row keys.Row) string {
	if i18n.LocalePeek() == "en" {
		return row.DescEN
	}
	return row.DescZH
}

func surfaceLabel(surface keys.Surface) string {
	name := string(surface)
	if name == "" {
		name = "workspace"
	}
	return i18n.T("shell.surface." + name)
}

func fuzzyMatch(query, text string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	t := strings.ToLower(text)
	if q == "" {
		return true
	}
	for _, term := range strings.Fields(q) {
		i := 0
		for _, r := range t {
			if i < len(term) && byte(r) == term[i] {
				i++
			}
		}
		if i < len(term) {
			return false
		}
	}
	return true
}

func helpMatches(query string, row keys.Row, desc, cap string) bool {
	if strings.TrimSpace(query) == "" {
		return true
	}
	if fuzzyMatch(query, desc) || fuzzyMatch(query, cap) {
		return true
	}
	for _, chord := range row.Keys {
		if fuzzyMatch(query, chord) || fuzzyMatch(query, keys.FormatChord(chord)) {
			return true
		}
	}
	for _, chord := range row.PrefixKeys {
		if fuzzyMatch(query, chord) {
			return true
		}
	}
	return false
}

func selectedSurface(app *state.App, reg *feature.Registry) keys.Surface {
	surface := keys.CurrentSurface(app, reg)
	if surface == keys.SurfaceNone || surface == keys.SurfaceFiles {
		return keys.SurfaceWorkspace
	}
	return surface
}

func helpRows(app *state.App, reg *feature.Registry, query string) []helpRow {
	store := keys.For(app)
	if store == nil {
		return nil
	}
	snap := store.Snapshot()
	surface := selectedSurface(app, reg)
	applies := func(row keys.Row) bool {
		if row.Scope == keys.ScopeGlobal {
			return true
		}
		if row.Scope == keys.ScopeWorkspace && surface == keys.SurfaceTerminal {
			return true
		}
		return string(row.Scope) == string(surface)
	}
	staticAvailable := func(row keys.Row) bool {
		return applies(row)
	}
	live := func(row keys.Row) bool {
		return keys.BindingLive(app, reg, row.ID)
	}
	var here, direct, prefix, other []helpRow
	var otherOrder []string
	otherMap := map[string][]helpRow{}
	addOther := func(row keys.Row, hr helpRow) {
		name := string(row.Scope)
		if _, ok := otherMap[name]; !ok {
			otherOrder = append(otherOrder, name)
		}
		otherMap[name] = append(otherMap[name], hr)
	}
	prefixText := ""
	if len(snap.Prefix.FirstStrokes) > 0 {
		prefixText = snap.Prefix.FirstStrokes[0]
	}
	for _, row := range snap.Rows {
		if row.ID == "palette.open" {
			continue
		}
		if !live(row) {
			continue
		}
		desc := bindingDesc(app, row)
		cap := ""
		if len(row.Keys) > 0 {
			cap = keys.FormatChord(row.Keys[0])
		} else if len(row.PrefixKeys) == 0 && row.Hint != "" {
			cap = keys.FormatChord(row.Hint)
		}
		if cap != "" {
			aliases := make([]string, 0, len(row.Keys))
			for _, chord := range row.Keys[1:] {
				aliases = append(aliases, keys.FormatChord(chord))
			}
			hr := helpRow{key: row.ID, kind: "entry", cap: cap, desc: desc, alias: strings.Join(aliases, ", ")}
			if !helpMatches(query, row, desc, cap) {
				hr.kind = ""
			}
			if hr.kind != "" {
				if row.Presentation == "onePress" && (staticAvailable(row) || row.Scope == keys.ScopeGlobal) {
					direct = append(direct, hr)
				} else if staticAvailable(row) {
					here = append(here, hr)
				} else if row.Scope != keys.ScopeGlobal {
					addOther(row, hr)
				} else {
					here = append(here, hr)
				}
			}
		}
		if len(row.PrefixKeys) > 0 && prefixText != "" && staticAvailable(row) {
			cap := keys.FormatPrefixChord(prefixText, row.PrefixKeys[0])
			aliases := make([]string, 0, len(row.PrefixKeys)-1)
			for _, chord := range row.PrefixKeys[1:] {
				aliases = append(aliases, keys.FormatPrefixChord(prefixText, chord))
			}
			if helpMatches(query, row, desc, cap) {
				prefix = append(prefix, helpRow{key: row.ID + ":prefix", kind: "entry", cap: cap, desc: desc, alias: strings.Join(aliases, ", ")})
			}
		}
	}
	var out []helpRow
	addSection := func(title string, rows []helpRow) {
		if len(rows) == 0 {
			return
		}
		out = append(out, helpRow{key: "section:" + title, kind: "section", title: title})
		out = append(out, rows...)
	}
	addSection(fmt.Sprintf(i18n.T("shell.helpHere"), surfaceLabel(surface)), here)
	addSection(i18n.T("shell.helpDirect"), direct)
	addSection(i18n.T("shell.helpPrefix"), prefix)
	for _, name := range otherOrder {
		addSection(fmt.Sprintf(i18n.T("shell.helpOther"), surfaceLabel(keys.Surface(name))), otherMap[name])
	}
	_ = other
	return out
}

func helpOverlay(app *state.App, reg *feature.Registry, store *keys.Store) {
	sz := typeScale(app)
	query := ui.NewSignal("")
	filtering := ui.NewSignal(false)
	closeHelp := func() {
		app.HelpOpen.Set(false)
		query.Set("")
		filtering.Set(false)
	}
	ui.Watch(app.HelpOpen.Get, func(open, _ bool) {
		if open {
			query.Set("")
			filtering.Set(false)
		}
	})
	ui.DialogBase(app.HelpOpen, func(backdrop, panel ui.Element) {
		size := ui.Current().Size()
		backdrop.Style(
			s.Align(s.Center), s.Justify(s.Start), s.Padding(24),
			s.PaddingTop(func() float32 { return size.Peek().Height * 0.12 }),
			s.Background(s.RGBA(0, 0, 0, 0.4)),
		)
		panel.Label(func() string { return i18n.T("shell.helpTitle") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(s.Percent(76)),
			s.Padding(24), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		).Focusable()
		var listView *ui.ListElement[helpRow, string]
		scroll := func(dy float32) {
			if listView != nil {
				listView.ScrollBy(dy)
			}
		}
		page := func() float32 { return max(size.Peek().Height*0.52, 200) }
		panel.OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods != 0 {
				return false
			}
			if filtering.Peek() {
				switch ev.Key {
				case ui.KeyUp:
					scroll(-24)
				case ui.KeyDown:
					scroll(24)
				case ui.KeyPageUp:
					scroll(-page())
				case ui.KeyPageDown:
					scroll(page())
				case ui.KeyHome:
					scroll(-1e6)
				case ui.KeyEnd:
					scroll(1e6)
				default:
					return false
				}
				return true
			}
			switch ev.Key {
			case ui.KeySlash:
				filtering.Set(true)
				query.Set("")
				return true
			case ui.KeyUnknown:
				return false
			}
			if ev.Key == ui.KeyUp {
				scroll(-24)
				return true
			}
			if ev.Key == ui.KeyDown {
				scroll(24)
				return true
			}
			if ev.Key == ui.KeyPageUp {
				scroll(-page())
				return true
			}
			if ev.Key == ui.KeyPageDown {
				scroll(page())
				return true
			}
			if ev.Key == ui.KeyHome {
				scroll(-1e6)
				return true
			}
			if ev.Key == ui.KeyEnd {
				scroll(1e6)
				return true
			}
			if ev.Key == ui.KeyEscape {
				closeHelp()
				return true
			}
			if ev.Key == ui.KeyPeriod && ev.Mods&ui.Shift != 0 {
				closeHelp()
				return true
			}
			return false
		})
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Gap(12)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(func() string { return i18n.T("shell.helpTitle") }).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(func() string {
					return fmt.Sprintf(i18n.T("shell.helpFocused"), surfaceLabel(selectedSurface(app, reg)))
				}).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				prefixDisplay := ""
				if store != nil && len(store.Snapshot().Prefix.FirstStrokes) > 0 {
					prefixDisplay = keys.FormatChord(store.Snapshot().Prefix.FirstStrokes[0])
				}
				if prefixDisplay == "" {
					prefixDisplay = i18n.T("shell.helpAll")
				}
				ui.Text(func() string { return fmt.Sprintf(i18n.T("shell.helpGrammar"), prefixDisplay) }).Style(
					s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			ui.Column().Style(s.NoShrink(true), s.Align(s.End), s.Gap(6)).Children(func() {
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("shell.helpScroll") }).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					hovered := ui.NewSignal(false)
					ui.Box().Style(
						s.Padding(2, 6), s.Radius(5), s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							p := app.Palette.Get()
							if hovered.Get() {
								return p.Hover
							}
							return s.Transparent
						}),
					).OnHover(hovered.Set).OnClick(closeHelp).Key("help-esc").Role(ui.RoleButton).
						Label(func() string { return i18n.T("shell.helpEsc") }).Children(func() {
						ui.Text(func() string { return i18n.T("shell.helpEsc") }).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
							s.TextColor(func() s.Color { return app.Palette.Get().Accent.Mix(app.Palette.Get().Ink, 0.15) }),
						)
					})
				})
			})
		})
		ui.Show(filtering, func() {
			var input *ui.TextInputElement
			ui.Box().Style(s.Width(s.Fill)).Children(func() {
				input = ui.TextInput(query)
				input.Placeholder(func() string { return i18n.T("shell.helpSearch") }).
					Key("help-filter").Label(func() string { return i18n.T("shell.helpSearch") }).
					OnKey(func(k ui.KeyEvent) bool {
						if k.Key == ui.KeyEscape {
							closeHelp()
							return true
						}
						return false
					}).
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
				input.Focus()
			})
		}, func() {
			ui.Text(func() string { return i18n.T("shell.helpFilter") }).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		items := func() []helpRow {
			return helpRows(app, reg, query.Get())
		}
		listView = ui.List(items, func(it helpRow) string { return it.key }, func(it helpRow, row ui.ListRow) {
			if it.kind == "section" {
				row.Element().Label(it.title)
				ui.Box().Style(s.Width(s.Fill), s.PaddingTop(8), s.PaddingBottom(2)).Children(func() {
					ui.Text(it.title).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				return
			}
			row.Element().Label(it.cap + " " + it.desc)
			ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Gap(12), s.Align(s.Center)).Children(func() {
				ui.Text(it.cap).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
					s.MinWidth(112),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(it.desc).Style(
					s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if it.alias != "" {
					ui.Text("("+it.alias+")").Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
		}).RowLabel(func(it helpRow) string {
			if it.kind == "section" {
				return it.title
			}
			return it.cap + " " + it.desc
		}).EstimatedRowHeight(28).
			RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
			Style(s.MaxHeight(func() float32 { return page() }), s.MinHeight(0), s.Width(s.Fill), s.Padding(0))
		listView.Children(func() {
			ui.Text(func() string { return i18n.T("shell.helpNoResults") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Padding(4, 0),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Effect(func() {
			if app.HelpOpen.Get() && !filtering.Get() {
				panel.Focus()
			}
		})
	})
}

func keyGuideOverlay(app *state.App, reg *feature.Registry, store *keys.Store) {
	sz := typeScale(app)
	show := func() bool {
		return store.ArmedSignal().Get() || store.HeldSignal().Get()
	}
	ui.Show(show, func() {
		ui.DynamicOn(func() string {
			snap := store.SnapSignal().Get()
			if snap == nil {
				return ""
			}
			mode := "none"
			if store.HeldSignal().Get() {
				mode = "held"
			} else if store.GuideSignal().Get() {
				mode = "prefix"
			} else if store.ArmedSignal().Get() {
				mode = "armed"
			}
			return fmt.Sprintf("%d:%s:%s", snap.Rev, mode, store.SurfaceSignal().Get())
		}, func(string) {
			snap := store.Snapshot()
			surface := keys.CurrentSurface(app, reg)
			mode := "armed"
			if store.Held() {
				mode = "held"
			} else if store.Guide() {
				mode = "prefix"
			}
			prefixText := ""
			if len(snap.Prefix.FirstStrokes) > 0 {
				prefixText = keys.FormatChord(snap.Prefix.FirstStrokes[0])
			}
			title := ""
			var lines []helpRow
			if mode == "held" {
				title = i18n.T("shell.heldTitle")
				for _, row := range keys.AvailableRows(app, reg, false) {
					if len(row.Keys) == 0 || row.Presentation != "onePress" && len(row.Keys[0]) == 0 {
						_ = row
					}
					if len(row.Keys) == 0 {
						continue
					}
					if row.Scope != keys.ScopeGlobal && row.Scope != keys.ScopeWorkspace && row.Scope != keys.ScopeSidebar && row.Scope != keys.ScopeFiles && row.Scope != keys.ScopeTerminal {
						continue
					}
					if string(row.Scope) != string(surface) && row.Scope != keys.ScopeGlobal && !(surface == keys.SurfaceTerminal && row.Scope == keys.ScopeWorkspace) {
						continue
					}
					lines = append(lines, helpRow{cap: keys.FormatChord(row.Keys[0]), desc: bindingDesc(app, row)})
				}
				if len(lines) == 0 {
					return
				}
				title = i18n.T("shell.heldTitle")
			} else if mode == "prefix" {
				title = fmt.Sprintf(i18n.T("shell.prefixGuideTitle"), prefixText)
				for _, row := range keys.AvailableRows(app, reg, true) {
					if len(row.PrefixKeys) == 0 {
						continue
					}
					lines = append(lines, helpRow{cap: keys.FormatPrefixChord(prefixText, row.PrefixKeys[0]), desc: bindingDesc(app, row)})
				}
				if len(lines) == 0 {
					return
				}
			} else {
				return
			}
			ui.Box().Style(
				s.Position(s.Absolute), s.Left(12), s.Bottom(func() float32 { return 40 }),
				s.Width(360), s.MaxHeight(320), s.Padding(12), s.Gap(6), s.Radius(10),
				s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Shadow(s.BoxShadow{Y: 8, Blur: 24, Color: s.RGBA(0, 0, 0, 0.22)}),
			).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
					ui.Text(title).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string {
						if mode == "held" {
							return i18n.T("shell.heldRelease")
						}
						return i18n.T("shell.prefixGuideEsc")
					}).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				for i, line := range lines {
					if i >= 9 {
						break
					}
					row := line
					ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
						ui.Text(row.cap).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
							s.MinWidth(96),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						ui.Text(row.desc).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
				}
			})
		})
	}, func() {})
}
