package bots

import (
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type listEntry struct {
	key, name, note string
	look            avatar.Look
	start           listStart
}

func listEntries(m *Model, l *listState) (mine, ready []listEntry) {
	p := m.Payload.Get()
	_ = m.LookRev.Get()
	roles := l.roles.Get()
	if l.rolesFailed.Get() {
		roles = nil
	}
	looks := listRoleLooks(len(roles), listWorn(m, p))
	for i := range roles {
		role := roles[i]
		mine = append(mine, listEntry{key: "mine:" + role.ID, name: role.Name, note: role.Purpose, look: looks[i],
			start: listStart{id: "own", mine: &role, look: looks[i]}})
	}
	slices.Reverse(mine)
	hasRove := listHasRove(listBots(p, false))
	for _, id := range listSampled {
		if id == "rove" && hasRove {
			continue
		}
		ready = append(ready, listEntry{key: id, name: listRoleName(id), note: listPeek("tag_" + id), look: listLooks[id], start: listStart{id: id}})
	}
	return mine, ready
}

func listEntryFace(app *state.App, e listEntry, size float32, ring s.Color) {
	repo := e.name
	if e.key == "rove" {
		repo = "rove"
	}
	listAvatar(app, repo, e.look, size, ring, size > 48)
}

func listBrowser(app *state.App, m *Model, l *listState) {
	root := ui.Column().Style(s.Width(s.Fill), s.PaddingTop(4))
	size := root.Size()
	root.Children(func() {
		wide := func() bool { w := size.Get().Width; return w == 0 || w >= 640 }
		ui.DynamicOn(wide, func(wide bool) {
			if wide {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Gap(24)).Children(func() {
					ui.Column().Style(s.Grow(46), s.Basis(0), s.MinWidth(0)).Children(func() { listPicker(app, m, l) })
					ui.Column().Style(s.Grow(54), s.Basis(0), s.MinWidth(0)).Children(func() { listShowcase(app, m, l) })
				})
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(16)).Children(func() {
				listShowcase(app, m, l)
				listPicker(app, m, l)
			})
		})
	})
}

func listPicked(m *Model, l *listState, mine, ready []listEntry) string {
	key := l.picked.Get()
	all := append(slices.Clone(mine), ready...)
	if slices.ContainsFunc(all, func(e listEntry) bool { return e.key == key }) {
		return key
	}
	if id := listRoleToTry(m.Payload.Get()); id != "" {
		return id
	}
	return ready[0].key
}

func listPicker(app *state.App, m *Model, l *listState) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(20)).Children(func() {
		listError(app, func() string {
			if l.rolesFailed.Get() {
				return listT("roleUnread")
			}
			return ""
		})
		ui.Dynamic(func() {
			mine, ready := listEntries(m, l)
			picked := listPicked(m, l, mine, ready)
			group := func(title string, entries []listEntry) {
				ui.Column().Key("botlist-group-"+title).Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
					listStr(app, listT(title), sz.Meta, listMuted, s.FontWeight(s.Medium), s.PaddingX(8))
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						for _, e := range entries {
							listPickRow(app, l, e, e.key == picked)
						}
					})
				})
			}
			if len(mine) > 0 {
				group("roleMine", mine)
			}
			group("chooseRole", ready)
		})
		ui.Row().Style(s.PaddingX(8)).Children(func() {
			link := listStr(app, listT("moreOnSite"), sz.Meta, func(p theme.Palette) s.Color { return p.Accent }, s.Underline(true), s.Cursor(s.CursorPointer))
			listPress(link, func() { ui.Current().OpenURL("https://rove.run/bots") })
		})
	})
}

func listPickRow(app *state.App, l *listState, e listEntry, on bool) {
	sz := kit.Type(app)
	rest := func(theme.Palette) s.Color { return app.Palette.Get().Menu }
	if !on {
		rest = nil
	}
	row := ui.Row().Key("botlist-pick-"+e.key).Style(s.Width(s.Fill), s.MinHeight(52), s.PaddingY(3), s.PaddingX(7), s.Gap(12), s.Align(s.Center), s.NoShrink(true), listHover(app, 8, rest))
	listPress(row, func() { l.picked.Set(e.key) }).Label(e.name).Children(func() {
		listEntryFace(app, e, 32, app.Palette.Get().Paper)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			listStr(app, e.name, sz.Body, listInk, s.FontWeight(s.Medium), s.SingleLine(true))
			listStr(app, e.note, sz.Meta, listMuted, s.SingleLine(true))
		})
		listIcon(app, "chevron-right", 10)
	})
}

func listShowcase(app *state.App, m *Model, l *listState) {
	current := func() string {
		mine, ready := listEntries(m, l)
		return listPicked(m, l, mine, ready)
	}
	ui.DynamicOn(current, func(key string) {
		mine, ready := listEntries(m, l)
		all := append(mine, ready...)
		i := slices.IndexFunc(all, func(e listEntry) bool { return e.key == key })
		if i < 0 {
			return
		}
		listRoleCard(app, m, all[i])
	})
}

func listRoleCard(app *state.App, m *Model, e listEntry) {
	sz := kit.Type(app)
	own := e.start.mine != nil
	line := func(p theme.Palette) s.Color { return p.Line }
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(15), s.Gap(8), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return line(app.Palette.Get()) }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.Enter(s.Opacity(0.2)), listTransition(180*time.Millisecond),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			listEntryFace(app, e, 56, s.Color{})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				listStr(app, e.name, sz.Title, listInk, s.FontWeight(s.Semibold), s.SingleLine(true))
				note := e.note
				if own {
					note = listPeek("roleMineOne")
				}
				listStr(app, note, sz.Meta, listMuted, s.Wrap(true))
			})
		})
		ui.Column().Style(s.Width(s.Fill), s.Padding(12), s.Gap(12), s.Radius(12), s.BorderWidth(1),
			s.BorderColor(func() s.Color { return line(app.Palette.Get()) }),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.SpaceBetween), s.Gap(8)).Children(func() {
				title, note := "sampleChat", listPeek("example")
				if own {
					title, note = "whatItDoes", ""
				}
				listStr(app, listPeek(title), sz.Meta, listMuted)
				listStr(app, note, sz.Meta, listMuted)
			})
			if own {
				listStr(app, e.note, sz.Body, listInk, s.Wrap(true), s.LineHeight(1.45))
				return
			}
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
				ui.Box().Style(s.MaxWidth(s.Percent(85)), s.PaddingX(12), s.PaddingY(8), s.Radius(12), s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
					listStr(app, listPeek("ask_"+e.key), sz.Body, listInk, s.Wrap(true), s.LineHeight(1.45))
				})
			})
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				listStr(app, e.name, sz.Body, listInk, s.FontWeight(s.Medium))
				listStr(app, listPeek("answer_"+e.key), sz.Body, listInk, s.Wrap(true), s.LineHeight(1.45))
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Align(s.Center), s.GapX(12), s.GapY(8), s.PaddingTop(4)).Children(func() {
			listButton(app, "botlist-setup-"+e.key, func() string { return listT("setUp", "name", e.name) }, kit.Primary, true, nil, func() {
				openNewBotStart(app, m, e.start)
			})
			listStr(app, listPeek("setUpNote"), sz.Meta, listMuted)
		})
	})
}
