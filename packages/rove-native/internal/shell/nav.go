package shell

import (
	"fmt"
	"net/url"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func relayLink(c desktop.Computer) string {
	q := url.Values{}
	q.Set("code", c.Code)
	q.Set("relay", c.Server)
	q.Set("token", c.Token)
	return strings.TrimRight(c.Server, "/") + "/#" + q.Encode()
}

func railBarLeft(bar ui.TitleBar) float32 {
	if bar.Height > 0 {
		return max(float32(72), bar.Left) + 8
	}
	return 8
}

func sidebarStripHeight(bar ui.TitleBar) float32 {
	if bar.Height == 0 {
		return 36
	}
	return max(float32(36), bar.Bottom)
}

func workspaceHeaderLeft(bar ui.TitleBar) float32 {
	return railBarLeft(bar)
}

func workspaceHeaderRight(bar ui.TitleBar) float32 {
	if bar.Right > 0 {
		return bar.Right + 4
	}
	return 4
}

func computerName(app *state.App) string {
	conn := app.Conn.Get()
	if conn.Hello == nil {
		return ""
	}
	if conn.Hello.Name != "" {
		return conn.Hello.Name
	}
	return trimHost(conn.Hello.Host)
}

func brandHead(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	sz := typeScale(app)
	wordmark := func(color func() s.Color) s.Attr {
		return s.Of(
			s.Font(theme.MonoFont),
			s.FontSize(sz.Title),
			s.FontWeight(s.Bold),
			s.LetterSpacing(func() float32 { return sz.Title() * 0.02 }),
			s.LineHeight(theme.BodyLineHeight),
			s.TextColor(color),
		)
	}
	accent := func() s.Color { return app.Palette.Get().Accent }
	ink := func() s.Color { return app.Palette.Get().Ink }
	ui.Row().Style(
		s.Width(s.Fill), s.Height(32), s.Padding(4, 16, 8, 16), s.Gap(8), s.Align(s.Center),
	).DragWindow().Children(func() {
		ui.Row().Style(s.Gap(func() float32 { return sz.Title() * 0.62 }), s.Align(s.Center), s.MarginTop(-2)).Children(func() {
			ui.Text("[").Style(wordmark(accent))
			ui.Text("rove").Style(wordmark(ink))
			ui.Text("]").Style(wordmark(accent))
		})
		ui.Show(func() bool { return computerName(app) != "" }, func() {
			hovered := ui.NewSignal(false)
			ui.Row().Style(
				s.Height(24), s.Gap(4), s.Align(s.Center), s.Shrink(1), s.MinWidth(0), s.Cursor(s.CursorPointer),
			).OnHover(hovered.Set).PopoverMenuButton(func(m *ui.Menu) {
				m.Item(i18n.T("shell.thisComputer")).Checked(true)
				for _, c := range desktop.SavedComputers() {
					comp := c
					label := comp.Name
					if label == "" {
						if u, err := url.Parse(comp.Server); err == nil && u.Host != "" {
							label = u.Host
						} else {
							label = comp.Server
						}
					}
					m.Item(label).OnClick(func() {
						go func() { _ = desktop.OpenComputer(relayLink(comp)) }()
					})
				}
			}, ui.PopoverMenuButtonOptions{}).Key("host-switcher").Role(ui.RoleButton).
				Label(func() string { return i18n.T("shell.switchComputer") }).
				Tooltip(func() string { return i18n.T("shell.switchComputer") }).Children(func() {
				ui.Text(func() string { return computerName(app) }).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
					s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Ink
						}
						return p.Muted
					}),
				)
				icons.Icon("chevron-down").Style(
					s.Width(10), s.Height(10), s.NoShrink(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Ink
						}
						return p.Muted
					}),
				)
			})
		}, func() {})
		ui.Box().Style(s.Grow(1))
		count := func() int { return state.PendingCount(app.Payload.Get(), app.Tabs.Get()) }
		label := func() string { return fmt.Sprintf(i18n.T("shell.inbox"), count()) }
		_, inboxPage := reg.Page("inbox")
		if inboxPage {
			hovered := ui.NewSignal(false)
			ui.Box().Style(
				s.Height(24), s.Padding(0, 4), s.Align(s.Center), s.Cursor(s.CursorPointer), s.MarginTop(4),
			).OnHover(hovered.Set).OnClick(func() { app.Page.Set("inbox") }).
				Key("rail-inbox").Role(ui.RoleButton).Label(label).Children(func() {
				ui.Text(label).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() || count() > 0 {
							return p.Accent
						}
						return p.Muted
					}),
				)
			})
		} else {
			ui.Box().Style(s.MarginTop(4)).Children(func() {
				ui.Text(label).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if count() > 0 {
							return p.Accent
						}
						return p.Muted
					}),
				)
			})
		}
		ui.Show(func() bool { return bar.Get().Height == 0 }, func() {
			historyButton(app, "nav-back", "chevron-left", "shell.navBack", -1)
			historyButton(app, "nav-forward", "chevron-right", "shell.navForward", 1)
			kit.IconButton(app, kit.IconButtonProps{Key: "sidebar-collapse", Icon: "layout-sidebar", Label: func() string { return i18n.T("shell.sidebarCollapse") },
				OnClick: func() { app.SidebarOpen.Set(false) }})
		}, func() {})
	})
}

type navPage struct {
	id, label, icon, badge, binding string
}

func pageNav(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	_ = bar
	exclude := map[string]bool{state.ContinuePage: true}
	if def := reg.DefaultPage(); def != "" {
		exclude[def] = true
	}
	for _, id := range []string{"settings", "usage", "inbox", "sessions", "new-session", "spaces", "widgets", "update", "worktrees", "whats-new"} {
		exclude[id] = true
	}
	known := []struct {
		id, key, icon, binding string
		badge                  bool
	}{
		{"bots", "shell.navBots", "ghost", "", true},
		{"kanban", "shell.navKanban", "layout-kanban", "kanban.open", false},
		{"routines", "shell.navRoutines", "repeat", "automations.open", false},
		{"connectors", "shell.navConnectors", "plug-connected", "", false},
		{"issues", "shell.navIssues", "circle-dot", "workItems.open", false},
	}
	knownIDs := map[string]bool{"mods": true}
	for _, k := range known {
		knownIDs[k.id] = true
	}
	var items []navPage
	for _, k := range known {
		p, ok := reg.Page(k.id)
		if !ok {
			continue
		}
		knownIDs[k.id] = true
		_ = p
		label := i18n.Peek(k.key)
		badge := ""
		if k.badge {
			badge = strings.ToUpper(i18n.Peek("shell.navBeta"))
		}
		items = append(items, navPage{id: k.id, label: label, icon: k.icon, badge: badge, binding: k.binding})
	}
	for _, p := range reg.Pages() {
		id := p.ID
		if exclude[id] || knownIDs[id] || id == "mods" || id == "compare" {
			continue
		}
		label := id
		if p.Title != nil && p.Title() != "" {
			label = p.Title()
		}
		icon := p.Icon
		if icon == "" {
			icon = "file"
		}
		binding := ""
		switch id {
		case "update":
			binding = "tasks.update"
		}
		items = append(items, navPage{id: id, label: label, icon: icon, binding: binding})
	}
	def := reg.DefaultPage()
	ui.Column().Style(s.Width(s.Fill), s.Padding(4, 8, 8, 8)).Children(func() {
		ui.Dynamic(func() {
			_ = app.ModFocus.Get()
			_ = app.ModPanes.Get()
			_ = app.Mods.Get()
			isActive := func(id string) bool {
				cur := app.Page.Get()
				if cur == "" {
					cur = def
				}
				if id == "mods" {
					return cur == "mods" && app.ModFocus.Get() == ""
				}
				return cur == id
			}
			if p, ok := reg.Page("new-session"); ok && p.VisibleFor(app) {
				navRow(app, "page:new", func() string { return i18n.T("shell.newTask") }, tabler("edit-box"),
					nil, func() {
						app.Page.Set("new-session")
					}, "", "task.new.global", true)
			}
			for _, item := range items {
				it := item
				if (it.id == "kanban" || it.id == "issues") && !app.Mods.Get()[it.id] {
					continue
				}
				if p, ok := reg.Page(it.id); ok && !p.VisibleFor(app) {
					continue
				}
				navRow(app, "page:"+it.id, func() string { return it.label }, tabler(it.icon),
					func() bool { return isActive(it.id) }, func() { app.Page.Set(it.id) }, it.badge, it.binding, false)
			}
			for _, row := range reg.NavRows(app) {
				navRow(app, row.Key, func() string { return row.Label }, row.Mark, row.Active, row.Click, "", "", false)
			}
			if _, ok := reg.Page("mods"); ok {
				seen := map[string]bool{}
				for _, pane := range app.ModPanes.Get() {
					if pane.Plugin == "" || seen[pane.Plugin] {
						continue
					}
					seen[pane.Plugin] = true
					plugin := pane.Plugin
					name := pane.Name
					if name == "" {
						name = plugin
					}
					navRow(app, "mod:"+plugin, func() string { return name }, tabler("puzzle"),
						func() bool { return app.Page.Get() == "mods" && app.ModFocus.Get() == plugin },
						func() {
							app.ModFocus.Set(plugin)
							app.Page.Set("mods")
						}, "", "", false)
				}
				navRow(app, "page:mods", func() string { return i18n.T("shell.navMods") }, tabler("apps"),
					func() bool { return isActive("mods") }, func() {
						app.ModFocus.Set("")
						app.Page.Set("mods")
					}, "", "", false)
			}
		})
	})
}

func tabler(name string) func() ui.Element { return func() ui.Element { return icons.Icon(name) } }

func navRow(app *state.App, key string, label func() string, mark func() ui.Element, active func() bool, onClick func(), badge string, bindingID string, plus bool) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	isActive := func() bool { return active != nil && active() }
	ui.Row().Style(
		s.Height(32), s.Width(s.Fill), s.Radius(8), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if isActive() {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		mark().Style(
			s.Width(16), s.Height(16), s.NoShrink(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if isActive() || hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
		ui.Text(label).Style(
			s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if isActive() || hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
		if badge != "" {
			ui.Box().Style(
				s.Padding(2, 8), s.Radius(999), s.NoShrink(true),
				s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
			).Children(func() {
				ui.Text(badge).Style(
					s.FontSize(sz.Meta), s.LineHeight(1), s.SingleLine(true),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						return p.Accent.Mix(p.Ink, 0.15)
					}),
				)
			})
		}
		if bindingID != "" {
			ui.Box().Style(s.Grow(1))
			ui.Show(func() bool { return keys.BadgeText(app, bindingID) != "" }, func() {
				ui.Text(func() string { return keys.BadgeText(app, bindingID) }).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}, func() {})
		}
		if plus {
			if bindingID == "" {
				ui.Box().Style(s.Grow(1))
			}
			ui.Box().Style(s.MarginRight(-4), s.NoShrink(true)).Children(func() {
				icons.Icon("add").Style(
					s.Width(16), s.Height(16),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
		}
	})
}

var _ = icons.Icon
