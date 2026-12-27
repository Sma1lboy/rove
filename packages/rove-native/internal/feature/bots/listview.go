package bots

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func directoryView(app *state.App, m *Model) {
	l := listBind(app, m)
	sz := kit.Type(app)
	leave := func() {
		p := m.Payload.Peek()
		if l.browsing.Peek() && !BotDirectory(p, "visible", "").Empty {
			l.browsing.Set(false)
			return
		}
		app.Page.Set("")
	}
	ui.Shortcut(0, ui.KeyEscape, leave)
	ui.Shortcut(0, ui.KeyQ, leave)
	ui.Shortcut(ui.Ctrl, ui.KeyC, leave)

	mode := func() string {
		if !m.Loaded.Get() {
			return "load"
		}
		if l.browsing.Get() || BotDirectory(m.Payload.Get(), "visible", "").Empty {
			return "roles"
		}
		return "list"
	}
	ui.ScrollView().Key("botlist-page").Style(s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0), s.Padding(24, 24, 16, 24), s.Align(s.Center)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(1216), s.NoShrink(true)).Children(func() {
			ui.DynamicOn(mode, func(kind string) {
				listHead(app, m, l, sz, kind)
				ui.Column().Style(s.Width(s.Fill), s.PaddingTop(12)).Children(func() {
					switch kind {
					case "load":
						listLoading(app, m)
					case "roles":
						listBrowser(app, m, l)
					default:
						listDirectory(app, m, l)
					}
				})
			})
		})
	})
	botDialogs(app, m)
	groupDialogs(app, m)
}

func listHead(app *state.App, m *Model, l *listState, sz theme.TypeScale, kind string) {
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.SpaceBetween), s.Align(s.Center), s.Gap(8), s.Wrap(true)).Children(func() {
		ui.Column().Style(s.Gap(2), s.MinWidth(0), s.Shrink(1)).Children(func() {
			listText(app, func() string { return i18n.T("bots.manager") }, sz.Display, listInk, s.FontWeight(s.Semibold), s.FixedLineHeight(32)).Role(ui.RoleHeading)
			if kind == "roles" {
				listText(app, func() string { return listT("about") }, sz.Body, listMuted, s.Wrap(true))
			}
		})
		ui.Row().Style(s.Align(s.Center), s.Gap(8), s.NoShrink(true)).Children(func() {
			switch kind {
			case "roles":
				ui.Show(func() bool { return !BotDirectory(m.Payload.Get(), "visible", "").Empty }, func() {
					kit.Link(app, "botlist-mine", func() string { return listT("mine") }, func() { l.browsing.Set(false) })
				})
				listButton(app, "botlist-custom", func() string { return listT("custom") }, kit.Neutral, true, nil, func() { openNewBot(app, m, "own") })
			case "list":
				listButton(app, "botlist-newgroup", func() string { return i18n.T("bots.newGroup") }, kit.Neutral, true, nil, func() {
					m.Query.Set("")
					openGroupDialog(app, m, "", nil)
				})
				listButton(app, "botlist-new", func() string { return "+ " + i18n.T("bots.fresh") }, kit.Primary, true, nil, func() { l.browsing.Set(true) })
			}
		})
	})
}

func listLoading(app *state.App, m *Model) {
	ui.Dynamic(func() {
		if msg := m.LoadErr.Get(); msg != "" {
			kit.Empty(app, kit.EmptyProps{Message: msg, Key: "botlist-retry", Retry: func() { go m.refresh() }})
			return
		}
		for i := range 3 {
			ui.Row().Key(i).Label(func() string { return i18n.T("bots.loading") }).Style(s.Width(s.Fill), s.Height(72), s.Align(s.Center), s.Gap(12), s.PaddingX(8), s.NoShrink(true)).Children(func() {
				block := func(w, h, r float32) {
					ui.Box().Style(s.Width(w), s.Height(h), s.Radius(r), s.NoShrink(true), s.Background(func() s.Color { return app.Palette.Get().Inset }))
				}
				block(48, 48, 24)
				ui.Column().Style(s.Gap(8)).Children(func() {
					block(160, 12, 4)
					block(280, 10, 4)
				})
			})
		}
	})
}

func listDirectory(app *state.App, m *Model, l *listState) {
	sz := kit.Type(app)
	ui.Row().Style(
		s.Width(s.Fill), s.Justify(s.SpaceBetween), s.Align(s.Center), s.Gap(8), s.Wrap(true),
		s.PaddingBottom(12), s.MarginBottom(12), s.BorderWidth(0, 0, 1, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Dynamic(func() {
			d := BotDirectory(m.Payload.Get(), "visible", "")
			tab := m.Tab.Get()
			label := func(key string, n int) func() string {
				return func() string {
					if n < 0 {
						return i18n.T(key)
					}
					return i18n.T(key) + " " + itoa(n)
				}
			}
			kit.Segmented(app, "botlist-tab", tab, []kit.Pick{
				{Value: "visible", Label: label("bots.visible", d.CountV)},
				{Value: "hidden", Label: label("bots.hidden", d.CountH)},
				{Value: "groups", Label: label("bots.groups", -1)},
			}, func(v string) {
				m.Tab.Set(v)
				if v == "groups" {
					m.refreshGroups()
				}
			})
		})
		listSearch(app, m, sz)
	})
	ui.Column().Style(
		s.Width(s.Fill),
		s.Opacity(func() float32 {
			if app.Conn.Get().Status != state.Open {
				return 0.5
			}
			return 1
		}),
		s.Blur(func() float32 {
			if app.Conn.Get().Status != state.Open {
				return 1.5
			}
			return 0
		}),
	).Children(func() {
		ui.Dynamic(func() { listTab(app, m, l) })
	})
}

func listSearch(app *state.App, m *Model, sz theme.TypeScale) {
	pal := app.Palette.Get()
	placeholder := func() string {
		if m.Tab.Get() == "groups" {
			return i18n.T("bots.searchGroups")
		}
		return i18n.T("bots.search")
	}
	ui.Box().Style(s.Width(240), s.Height(32), s.NoShrink(true)).Children(func() {
		field := ui.TextInput(m.Query).Placeholder(placeholder)
		field.Key("botlist-search").Label(placeholder).OnKey(func(ev ui.KeyEvent) bool {
			return ev.Key == ui.KeyEscape && ev.Mods == 0 || ev.Key == ui.KeyC && ev.Mods == ui.Ctrl
		}).Style(listInput(app), s.PaddingLeft(32), s.PaddingRight(32), s.Background(pal.Surface), s.BorderColor(pal.Line), s.FontSize(sz.Meta))
		icons.Icon("search").Style(s.Position(s.Absolute), s.Left(12), s.Top(9), s.Width(14), s.Height(14), s.TextColor(pal.Subtle))
		ui.Show(func() bool { return m.Query.Get() != "" }, func() {
			ui.Box().Style(s.Position(s.Absolute), s.Right(2), s.Top(2)).Children(func() {
				kit.IconButton(app, kit.IconButtonProps{Key: "botlist-search-clear", Icon: "close", IconSize: 12, Label: func() string { return listT("searchClear") }, OnClick: func() { m.Query.Set("") }})
			})
		})
	})
}

func listTab(app *state.App, m *Model, l *listState) {
	p := m.Payload.Get()
	_ = m.LookRev.Get()
	_ = m.Busy.Get()
	tab := m.Tab.Get()
	query := m.Query.Get()
	if tab == "groups" {
		groupRows(app, m, strings.ToLower(strings.TrimSpace(query)))
		return
	}
	d := BotDirectory(p, tab, query)
	switch {
	case len(d.Visible) > 0:
		for i, task := range d.Visible {
			listRow(app, m, task, tab == "hidden", i == len(d.Visible)-1)
		}
	case d.Term != "":
		listEmpty(app, i18n.T("bots.noMatch"), "botlist-nomatch", listT("clearSearch"), func() { m.Query.Set("") })
	case tab == "hidden":
		listEmpty(app, i18n.T("bots.noHidden"), "", "", nil)
	default:
		listEmpty(app, i18n.T("bots.noVisible"), "botlist-showhidden", listT("showHidden"), func() { m.Tab.Set("hidden") })
	}
	if tab == "visible" && d.Term == "" {
		listTryRole(app, m, l, p)
	}
}

func listEmpty(app *state.App, message, key, action string, run func()) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(12), s.MarginY(40)).Children(func() {
		listStr(app, message, sz.Body, listMuted, s.Wrap(true))
		if run != nil {
			listButton(app, key, kit.Fixed(action), kit.Neutral, false, nil, run)
		}
	})
}
