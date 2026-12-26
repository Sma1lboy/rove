package chat

import (
	"fmt"
	"slices"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type chatSearchState struct {
	open        *ui.Signal[bool]
	query       *ui.Signal[string]
	results     *ui.Signal[bool]
	position    *ui.Signal[int]
	focus       *ui.Signal[string]
	scrollIndex *ui.Signal[int]
}

var chatSearches sync.Map

func searchFor(m *Model) *chatSearchState {
	if v, ok := chatSearches.Load(m); ok {
		return v.(*chatSearchState)
	}
	st := &chatSearchState{
		open: ui.NewSignal(false), query: ui.NewSignal(""), results: ui.NewSignal(true),
		position: ui.NewSignal(0), focus: ui.NewSignal(""), scrollIndex: ui.NewSignal(-1),
	}
	actual, _ := chatSearches.LoadOrStore(m, st)
	return actual.(*chatSearchState)
}

func searchSignature(m *Model, query string) string {
	var b strings.Builder
	b.WriteString(query)
	for _, e := range m.Entries.Get() {
		text := e.Text.Peek()
		fmt.Fprintf(&b, "|%s:%d", e.Key, len(text))
		for _, t := range e.Tools.Peek() {
			fmt.Fprintf(&b, ":%s:%d:%d", t.Name, len(t.Summary), len(t.Output))
		}
	}
	return b.String()
}

func entrySearchText(e *Entry) string {
	var b strings.Builder
	b.WriteString(e.Text.Peek())
	for _, t := range e.Tools.Peek() {
		if b.Len() > 0 {
			b.WriteString("\n")
		}
		b.WriteString(t.Name)
		if t.Summary != "" {
			b.WriteString(" " + t.Summary)
		}
		if t.Output != "" {
			b.WriteString("\n" + t.Output)
		}
	}
	return b.String()
}

func chatSearchBar(app *state.App, m *Model) {
	ss := searchFor(m)
	// A query belongs to the session it was typed in.
	ui.Watch(func() string {
		m.Entries.Get()
		return m.current().key()
	}, func(key, prev string) {
		if prev != "" && key != prev {
			closeSearch(ss)
		}
	})
	ui.Show(ss.open.Get, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(8, 12, 4, 12), s.Gap(8), s.Align(s.Center), s.Justify(s.Center),
		).Children(func() {
			ui.Row().Style(
				s.Width(s.Fill), s.MaxWidth(768), s.Height(34), s.Padding(0, 10), s.Gap(8), s.Align(s.Center),
				s.Radius(8), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				icons.Icon("search").Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				input := ui.TextInput(ss.query)
				input.Placeholder(func() string { return i18n.T("chat.searchPlaceholder") }).
					Style(
						s.Grow(1), s.MinWidth(0), s.Height(30), s.Padding(0), s.Radius(0),
						s.FontSize(bodySize(app)), s.LineHeight(1.4),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				input.Key("chat-search-input").Label(func() string { return i18n.T("chat.searchPlaceholder") })
				input.OnChange(func() {
					ss.results.Set(true)
					ss.focus.Set("")
					ss.position.Set(0)
				})
				input.OnTextKey(func(k ui.TextKey) bool {
					if k.Key != ui.KeyEnter {
						return false
					}
					if k.Mods&ui.Shift != 0 {
						nextSearchMatch(m, ss, -1)
					} else {
						nextSearchMatch(m, ss, 1)
					}
					return true
				})
				input.Focus()
				ui.Show(func() bool { return strings.TrimSpace(ss.query.Get()) != "" }, func() {
					matches := searchMatches(m, ss.query.Get())
					ui.Show(func() bool { return len(matches) > 0 }, func() {
						searchNavButton(app, "chat-search-prev", "chevron-up", i18n.T("chat.searchPrevious"), func() {
							nextSearchMatch(m, ss, -1)
						})
						ui.Text(func() string {
							all := searchMatches(m, ss.query.Get())
							if ss.focus.Get() == "" || len(all) == 0 {
								return fmt.Sprintf(i18n.T("chat.searchCount"), len(all))
							}
							pos := ss.position.Get()
							if pos < 0 || pos >= len(all) {
								pos = 0
							}
							return fmt.Sprintf(i18n.T("chat.searchPosition"), pos+1, len(all))
						}).Style(
							s.FontSize(metaSize(app)), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						searchNavButton(app, "chat-search-next", "chevron-down", i18n.T("chat.searchNext"), func() {
							nextSearchMatch(m, ss, 1)
						})
					}, func() {
						ui.Text(func() string {
							return fmt.Sprintf(i18n.T("chat.searchCount"), 0)
						}).Style(
							s.FontSize(metaSize(app)), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				}, func() {})
				hovered := ui.NewSignal(false)
				ui.Button("").Key("chat-search-close").Label(func() string { return i18n.T("chat.searchClose") }).
					Tooltip(func() string { return i18n.T("chat.searchClose") }).
					OnHover(hovered.Set).
					OnClick(func() { closeSearch(ss) }).
					Style(s.Width(24), s.Height(24), s.Padding(0), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(13), s.Height(13),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		})
	}, func() {})
}

func searchMatches(m *Model, query string) []*Entry {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return nil
	}
	var out []*Entry
	for _, e := range m.Entries.Peek() {
		if strings.Contains(strings.ToLower(entrySearchText(e)), q) {
			out = append(out, e)
		}
	}
	return out
}

func entryRoleLabel(role string) string {
	switch role {
	case "user":
		return i18n.Peek("chat.searchUser")
	case "assistant":
		return i18n.Peek("chat.searchAssistant")
	case "system":
		return i18n.Peek("chat.systemLabel")
	}
	return i18n.Peek("chat.searchSystem")
}

func searchSnippet(text, query string) string {
	if text == "" {
		return ""
	}
	q := strings.ToLower(strings.TrimSpace(query))
	lines := strings.Split(text, "\n")
	for _, line := range lines {
		if strings.Contains(strings.ToLower(line), q) {
			r := []rune(strings.TrimSpace(line))
			if len(r) > 180 {
				return string(r[:179]) + "…"
			}
			return string(r)
		}
	}
	r := []rune(strings.TrimSpace(lines[0]))
	if len(r) > 180 {
		return string(r[:179]) + "…"
	}
	return string(r)
}

func chatSearchResults(app *state.App, m *Model) {
	ss := searchFor(m)
	ui.DynamicOn(func() string {
		return searchSignature(m, ss.query.Get())
	}, func(string) {
		matches := searchMatches(m, ss.query.Peek())
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12, 12, 16, 12)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(768), s.Gap(8)).Children(func() {
					if len(matches) == 0 {
						ui.Text(func() string { return i18n.T("chat.searchEmpty") }).Style(
							s.FontSize(bodySize(app)), s.Padding(8, 4),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						return
					}
					for i, e := range matches {
						entry := e
						idx := i
						text := searchSnippet(entrySearchText(entry), ss.query.Peek())
						hovered := ui.NewSignal(false)
						ui.Column().Key("chat-search-result:"+entry.Key).
							Role(ui.RoleButton).Label(text).Tooltip(text).
							OnHover(hovered.Set).
							OnClick(func() { jumpSearchMatch(m, ss, matches, idx) }).
							Style(
								s.Width(s.Fill), s.Padding(10, 12), s.Gap(3), s.Radius(8),
								s.Cursor(s.CursorPointer),
								s.Background(func() s.Color {
									p := app.Palette.Get()
									if hovered.Get() {
										return p.Hover
									}
									return p.Inset
								}),
								s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							).Children(func() {
							ui.Text(entryRoleLabel(entry.Role)).Style(
								s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							ui.Text(text).Style(
								s.FontSize(bodySize(app)), s.LineHeight(1.45), s.Wrap(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
						})
					}
				})
			})
		})
	})
}

func searchNavButton(app *state.App, key, iconName, label string, onClick func()) {
	hovered := ui.NewSignal(false)
	ui.Button("").Key(key).Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(onClick).
		Style(s.Width(22), s.Height(22), s.Padding(0), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(13), s.Height(13),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func closeSearch(ss *chatSearchState) {
	ss.open.Set(false)
	ss.query.Set("")
	ss.results.Set(true)
	ss.focus.Set("")
	ss.position.Set(0)
	ss.scrollIndex.Set(-1)
}

func jumpSearchMatch(m *Model, ss *chatSearchState, matches []*Entry, index int) {
	if len(matches) == 0 {
		return
	}
	if index < 0 || index >= len(matches) {
		index = 0
	}
	ss.position.Set(index)
	ss.focus.Set(matches[index].Key)
	ss.results.Set(false)
	ss.scrollIndex.Set(slices.Index(m.Entries.Peek(), matches[index]))
}

func nextSearchMatch(m *Model, ss *chatSearchState, step int) {
	matches := searchMatches(m, ss.query.Peek())
	if len(matches) == 0 {
		return
	}
	index := 0
	if ss.focus.Peek() != "" {
		index = ss.position.Peek() + step
		if step < 0 && index < 0 {
			index = len(matches) - 1
		}
		if step > 0 && index >= len(matches) {
			index = 0
		}
	}
	jumpSearchMatch(m, ss, matches, index)
}

func registerSearchShortcuts(app *state.App, m *Model) {
	ss := searchFor(m)
	ui.Shortcut(ui.Cmd, ui.KeyF, func() {
		if ss.open.Peek() {
			closeSearch(ss)
			return
		}
		ss.open.Set(true)
		ss.results.Set(true)
		ss.focus.Set("")
		ss.position.Set(0)
	})
	ui.Shortcut(0, ui.KeyEscape, func() {
		if ss.open.Peek() {
			closeSearch(ss)
		}
	})
}

func searchActive(m *Model) bool {
	ss := searchFor(m)
	return ss.open.Get() && ss.results.Get() && strings.TrimSpace(ss.query.Get()) != ""
}
