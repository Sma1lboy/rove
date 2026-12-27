package files

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func scopeMenu(app *state.App, m *Model, sess *session) ui.Element {
	sz := kit.Type(app)
	anchor := ui.ButtonBase().
		Key("changes-scope").
		Role(ui.RoleButton).
		Label(func() string { return m.scopeLabel(sess) }).
		Tooltip(func() string { return m.scopeLabel(sess) }).
		Expanded(func() bool { return sess.menuOpen.Get() }).
		OnClick(func() { sess.menuOpen.Set(!sess.menuOpen.Peek()) }).
		Style(append(controlButtonAttrs(app, 12), s.MaxWidth(248))...)
	anchor.Children(func() {
		ui.Text(func() string { return m.scopeLabel(sess) }).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		fileIcon("chevron-down").Style(s.Width(10), s.Height(10), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	})
	ui.Popover(anchor, sess.menuOpen, func(panel ui.Element) {
		panel.Style(s.Padding(4), s.Radius(12), s.MinWidth(240), s.MaxWidth(320)).Children(func() {
			ui.DynamicOn(func() string { return fmt.Sprint(sess.menuPanel.Get()) }, func(_ string) {
				if sess.menuPanel.Peek() == panelScopes {
					scopePanel(app, m, sess)
				} else {
					refPanel(app, m, sess)
				}
			})
		})
	}, ui.Placement{Side: ui.SideBottom, Align: s.Start, Offset: 4})
	return anchor
}

func menuItemStyle(app *state.App, hover *ui.Signal[bool]) []s.Attr {
	return []s.Attr{
		s.Height(28), s.Width(s.Fill), s.Padding(0, 8), s.Radius(6),
		s.Direction(s.Horizontal), s.Justify(s.Start),
		s.Align(s.Center), s.Gap(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hover.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	}
}

func scopePanel(app *state.App, m *Model, sess *session) {
	sz := kit.Type(app)
	scopes := scopeChoices(sess)
	cur := sess.scope.Peek()
	turn := cur == scopeTurn
	against := scopeAgainst(sess)
	ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
		for i := range scopes {
			choice := scopes[i]
			selected := cur == choice.value
			hover := ui.NewSignal(false)
			ui.ButtonBase().
				Key("scope:" + choice.key).
				Role(ui.RoleMenuItem).
				Label(func() string { return i18n.Peek(choice.key) }).
				OnHover(hover.Set).
				OnClick(func() {
					sess.menuOpen.Set(false)
					sess.scope.Set(choice.value)
				}).
				Style(menuItemStyle(app, hover)...).
				Children(func() {
					ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						if selected {
							fileIcon("check").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
						}
					})
					ui.Text(i18n.Peek(choice.key)).Style(s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				})
		}
		if against == "" {
			return
		}
		ui.Box().Style(s.Height(1), s.Width(s.Fill), s.Margin(4, 0),
			s.Background(func() s.Color { return app.Palette.Get().Line }))
		hover := ui.NewSignal(false)
		text := func() string {
			if turn {
				return i18n.T("files.pickTurn")
			}
			return fmt.Sprintf(i18n.T("files.compareAgainst"), against)
		}
		ui.ButtonBase().
			Key("changes-pick-ref").
			Role(ui.RoleMenuItem).
			Label(text).
			OnHover(hover.Set).
			OnClick(func() {
				if turn {
					m.openTurnPanel(sess)
				} else {
					m.openBasePanel(sess)
				}
			}).
			Style(menuItemStyle(app, hover)...).
			Children(func() {
				ui.Text(text).Style(s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
	})
}

type refItem struct {
	key    string
	text   string
	dim    string
	accent bool
	pick   func()
}

func (m *Model) refItems(sess *session) []refItem {
	var out []refItem
	if sess.menuPanel.Peek() == panelTurn {
		for _, c := range turnChoices(sess, sess.refQuery.Peek()) {
			out = append(out, refItem{fmt.Sprintf("turn:%d", c.n), c.text, c.dim, c.accent, func() { m.pickTurn(sess, c.n) }})
		}
		return out
	}
	for i, c := range baseChoices(sess, sess.refQuery.Peek()) {
		out = append(out, refItem{fmt.Sprintf("ref:%d:%s", i, c.ref), c.text, c.dim, c.accent, func() { m.pickBase(sess, c.ref) }})
	}
	return out
}

func refPanel(app *state.App, m *Model, sess *session) {
	sz := kit.Type(app)
	turn := sess.menuPanel.Peek() == panelTurn
	placeholder, first := "files.basePlaceholder", -1
	if turn {
		placeholder, first = "files.turnPlaceholder", 0
	}
	sel := ui.NewSignal(first)
	ui.Watch(sess.refQuery.Get, func(_, _ string) { sel.Set(first) })
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.TextInput(sess.refQuery).
			Placeholder(func() string { return i18n.T(placeholder) }).
			OnTextKey(func(k ui.TextKey) bool {
				switch k.Key {
				case ui.KeyEscape:
					sess.menuOpen.Set(false)
					return true
				case ui.KeyDown:
					sel.Set(min(sel.Peek()+1, len(m.refItems(sess))-1))
					return true
				case ui.KeyUp:
					sel.Set(max(sel.Peek()-1, first))
					return true
				case ui.KeyEnter:
					items := m.refItems(sess)
					typed := strings.TrimSpace(sess.refQuery.Peek())
					if at := sel.Peek(); at >= 0 && at < len(items) {
						items[at].pick()
					} else if turn {
						if n, err := strconv.Atoi(strings.TrimPrefix(typed, "#")); err == nil {
							m.pickTurn(sess, n)
						}
					} else {
						m.pickBase(sess, typed)
					}
					return true
				}
				return false
			}).
			Key("changes-ref-query").
			Label(func() string { return i18n.T(placeholder) }).
			AutoFocus().
			Style(
				s.Width(s.Fill), s.Height(28), s.Padding(2, 8), s.Radius(6),
				s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(s.Transparent), s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				s.FocusWithin(s.BorderColor(s.Palette.Accent)),
			)
		ui.Show(func() bool { sess.rev.Get(); return sess.refsErr != "" }, func() {
			ui.Text(func() string {
				sess.rev.Get()
				return fmt.Sprintf(i18n.T("files.couldNotRead"), sess.refsErr)
			}).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return errorInk(app) }),
			)
		}, func() {})
		ui.DynamicOn(func() string {
			return fmt.Sprintf("%s|%d|%d", sess.refQuery.Get(), sess.rev.Get(), sel.Get())
		}, func(_ string) {
			if sess.refs == nil {
				pendingRows(app, 4, 20, 4, 8, 4, 8)
				return
			}
			refList(app, m.refItems(sess), sel.Peek())
		})
	})
}

func refList(app *state.App, items []refItem, sel int) {
	sz := kit.Type(app)
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(264)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
			for i, c := range items {
				hover := ui.NewSignal(i == sel)
				row := ui.ButtonBase().
					Key(c.key).
					Role(ui.RoleMenuItem).
					Label(c.text).
					OnHover(func(on bool) { hover.Set(on || i == sel) }).
					OnClick(c.pick).
					Style(menuItemStyle(app, hover)...)
				row.Children(func() {
					ui.Text(c.text).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							if c.accent {
								return p.Accent.Mix(p.Ink, 0.15)
							}
							return p.Ink
						}),
					)
					if c.dim != "" {
						ui.Text(c.dim).Style(
							s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true), s.MaxWidth(150),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
				})
				if i == sel {
					row.ScrollIntoView(ui.ScrollIntoViewOptions{NearestContainer: true})
				}
			}
		})
	})
}
