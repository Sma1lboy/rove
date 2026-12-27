package sessions

import (
	"maps"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func groupLabel(mode GroupMode) string {
	switch mode {
	case GroupState:
		return i18n.T("sessions.groupState")
	case GroupLatest:
		return i18n.T("sessions.groupLatest")
	default:
		return i18n.T("sessions.groupProject")
	}
}

func sortLabel(mode SortMode) string {
	switch mode {
	case SortActivity:
		return i18n.T("sessions.sortActivity")
	case SortAttention:
		return i18n.T("sessions.sortAttention")
	case SortName:
		return i18n.T("sessions.sortName")
	case SortDefault:
		return i18n.T("sessions.sortDefault")
	default:
		return i18n.T("sessions.sortRecent")
	}
}

func groupRow(r *rail, it Item, shown func() []string) {
	app, reg, collapsed, change := r.app, r.reg, r.a.collapsed, r.change
	group := it.Group
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	menuOpen := ui.NewSignal(false)
	toggle := func() {
		collapsed.Update(func(m map[string]bool) map[string]bool {
			next := maps.Clone(m)
			if next == nil {
				next = map[string]bool{}
			}
			next[group] = !next[group]
			return next
		})
	}
	openLabel := func() {
		if it.Bots && reg != nil {
			if _, ok := reg.Page("bots"); ok {
				app.Page.Set("bots")
				return
			}
		}
		if !it.Bots && !it.Ungrouped && it.Repo != "" && reg != nil {
			if _, ok := reg.Page("sessions"); ok {
				OpenProject(app, it.Repo)
				return
			}
		}
		toggle()
	}
	hoverBg := hoverFill(app, hovered)
	iconColor := func() s.Color {
		p := app.Palette.Get()
		if hovered.Get() {
			return p.Ink
		}
		return p.Muted
	}
	row := ui.Box()
	switch {
	case it.Ungrouped:
		row.PopoverMenu(ungroupedMenu(app))
	case !it.Bots && it.Repo != "":
		row.PopoverMenu(projectMenu(app, it.Repo, it.Label, shown))
	}
	r.dragRow(row, it)
	row.Style(
		s.Opacity(func() float32 { return r.dimmed(it.Key) }),
		s.Background(func() s.Color {
			if r.lifted(it.Key) {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
		s.Height(float32(it.Height)), s.Padding(0),
		s.PaddingTop(float32(it.Top)), s.PaddingBottom(4), s.PaddingLeft(8), s.PaddingRight(8),
		s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(openLabel).Key("group:" + group).Role(ui.RoleButton).
		Label(it.Label).Expanded(func() bool { return !collapsed.Get()[group] }).Children(func() {
		ui.Row().Style(s.Height(20), s.Width(s.Fill), s.Padding(0, 8), s.Gap(0), s.Align(s.Center)).Children(func() {
			ui.Box().Style(s.Shrink(1), s.MinWidth(0), s.Cursor(s.CursorPointer)).
				OnClick(openLabel).Key("group-name:" + group).Role(ui.RoleButton).Label(it.Label).Children(func() {
				ui.Text(it.Label).Style(
					s.FontSize(sz.Meta()), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.Shrink(1), s.MinWidth(0),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Ink
						}
						return p.Subtle
					}),
				)
			})
			ui.Box().Style(s.Width(16), s.Height(20), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
				s.Cursor(s.CursorPointer)).
				OnClick(toggle).Key("group-toggle:" + group).Role(ui.RoleButton).
				Label(func() string {
					if collapsed.Get()[group] {
						return i18n.T("sessions.expandGroup")
					}
					return i18n.T("sessions.collapseGroup")
				}).Expanded(func() bool { return !collapsed.Get()[group] }).Children(func() {
				ui.Show(func() bool { return collapsed.Get()[group] }, func() {
					icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				}, func() {
					icons.Icon("chevron-down").Style(
						s.Width(12), s.Height(12),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						s.Opacity(func() float32 {
							if hovered.Get() {
								return 1
							}
							return 0
						}),
					)
				})
			})
			ui.Box().Style(s.Grow(1))
			ui.Row().Style(s.Gap(0), s.Align(s.Center), s.MarginRight(-4)).Children(func() {
				visible := func() float32 {
					if hovered.Get() || menuOpen.Get() {
						return 1
					}
					return 0
				}
				filter := roundBox(20, hoverBg).Style(s.Opacity(visible)).PopoverMenuButton(func(m *ui.Menu) {
					m.Submenu(i18n.T("sessions.groupBy"), func(m *ui.Menu) {
						for _, mode := range groupOrder {
							md := mode
							m.Item(groupLabel(md)).Checked(modesFor(app).group == md).OnClick(func() {
								change("", md)
							})
						}
					})
					m.Submenu(i18n.T("sessions.sortBy"), func(m *ui.Menu) {
						for _, mode := range sortOrder {
							md := mode
							m.Item(sortLabel(md)).Checked(modesFor(app).sort == md).OnClick(func() {
								change(md, "")
							})
						}
					})
				}, ui.PopoverMenuButtonOptions{Open: menuOpen})
				filter.Key("group-view:" + group).Role(ui.RoleButton).Label(func() string { return i18n.T("sessions.viewTitle") }).
					Tooltip(func() string { return i18n.T("sessions.viewTitle") }).Children(func() {
					icons.Icon("filter").Style(s.Width(16), s.Height(16), s.TextColor(iconColor))
				})
				if it.CanAdd && r.canNewSession {
					roundBox(20, hoverBg).Style(s.Opacity(visible)).OnClick(func() {
						feature.OpenNewSession(app, state.NewSessionSeed{Repo: it.Repo, Ungrouped: it.Ungrouped})
					}).
						Key("group-add:" + group).Role(ui.RoleButton).
						Label(func() string { return i18n.T("sessions.newTask") }).
						Tooltip(func() string { return i18n.T("sessions.newTask") }).Children(func() {
						icons.Icon("add").Style(s.Width(16), s.Height(16), s.TextColor(iconColor))
					})
				}
			})
		})
	})
}
