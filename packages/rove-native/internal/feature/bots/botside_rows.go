package bots

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func groupFace(app *state.App, m *Model, g BotGroup, size float32) {
	face := float32(int(size*0.64 + 0.5))
	ui.Box().Style(s.Width(size), s.Height(size), s.NoShrink(true)).Children(func() {
		for i, mem := range g.Members[:min(len(g.Members), 2)] {
			box := ui.Box().Style(s.Position(s.Absolute), s.Width(face), s.Height(face))
			if i == 0 {
				box.Style(s.Top(0), s.Left(0))
			} else {
				box.Style(s.Bottom(0), s.Right(0))
			}
			box.Children(func() {
				botsideFace(app, m, mem.TaskID, mem.ID, face, botsideResting(m, mem.TaskID))
			})
		}
	})
}

func botsideStack(app *state.App, m *Model, members []GroupMember, size float32) {
	sz := kit.Type(app)
	ui.Row().Style(s.Align(s.Center), s.NoShrink(true)).Children(func() {
		for i, mem := range members[:min(len(members), 3)] {
			box := ui.Box().Style(s.Radius(size/2+2), s.BorderWidth(2), s.NoShrink(true),
				s.BorderColor(func() s.Color { return app.Palette.Get().Paper }),
				s.Background(func() s.Color { return app.Palette.Get().Paper }))
			if i > 0 {
				box.Style(s.MarginLeft(-8))
			}
			box.Children(func() {
				botsideFace(app, m, mem.TaskID, mem.ID, size, botsideResting(m, mem.TaskID))
			})
		}
		if more := len(members) - 3; more > 0 {
			botsideText(app, kit.Fixed("+"+itoa(more)), sz.Meta, botsideMuted, s.MarginLeft(4))
		}
	})
}

func botsideLine(g BotGroup) string {
	last := g.Last
	if !g.LastPlain {
		last = botsidePlain(last)
	}
	if last != "" {
		if g.LastBy != "" {
			return g.LastBy + ": " + last
		}
		return last
	}
	names := make([]string, len(g.Members))
	for i, mem := range g.Members {
		names[i] = mem.Name
	}
	joined := strings.Join(names, " · ")
	if strings.HasPrefix(g.Name, joined) {
		return bt("botside.groupSub", "count", itoa(len(g.Members)))
	}
	return joined
}

func botsidePlain(text string) string {
	text = strings.NewReplacer("**", "", "__", "", "`", "").Replace(text)
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = strings.TrimLeft(line, "#> -*")
	}
	return strings.Join(strings.Fields(strings.Join(lines, " ")), " ")
}

func botsidePollGroups(app *state.App, m *Model) {
	st := botside(m)
	st.groupsPoll++
	gen := st.groupsPoll
	ui.OnCleanup(func() {
		if st.groupsPoll == gen {
			st.groupsPoll++
		}
	})
	var tick func()
	tick = func() {
		time.AfterFunc(1200*time.Millisecond, func() {
			app.Post(func() {
				if st.groupsPoll != gen || app.Page.Peek() != "bots" || m.GroupID.Peek() != "" {
					return
				}
				if slices.ContainsFunc(m.GroupList.Peek(), func(g BotGroup) bool { return g.Busy }) {
					m.refreshGroups()
				}
				tick()
			})
		})
	}
	tick()
}

func groupRows(app *state.App, m *Model, term string) {
	botsideBind(m)
	sz := kit.Type(app)
	term = strings.ToLower(strings.TrimSpace(term))
	if !m.GroupsLoaded.Peek() || m.GroupsErr.Peek() != "" {
		m.refreshGroups()
	}
	botsidePollGroups(app, m)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Dynamic(func() {
			loaded := m.GroupsLoaded.Get()
			failed := m.GroupsErr.Get()
			groups := m.GroupList.Get()
			_ = m.LookRev.Get()
			_ = m.Payload.Get()
			if !loaded {
				ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(32)).Children(func() { ui.Spinner() })
				return
			}
			if failed != "" && len(groups) == 0 {
				kit.Empty(app, kit.EmptyProps{Message: i18n.T("bots.loadingGroups"), Error: failed, Retry: func() { m.refreshGroups() }, Key: "botside-groups-retry"})
				return
			}
			var shown []BotGroup
			for _, g := range groups {
				names := []string{g.Name}
				for _, mem := range g.Members {
					names = append(names, mem.Name)
				}
				if slices.ContainsFunc(names, func(n string) bool { return strings.Contains(strings.ToLower(n), term) }) {
					shown = append(shown, g)
				}
			}
			if len(shown) == 0 {
				key := "bots.needAnother"
				if term != "" {
					key = "bots.noGroupMatch"
				} else if len(botsideGroupable(m)) >= 2 {
					key = "bots.noGroups"
				}
				kit.Empty(app, kit.EmptyProps{Message: i18n.T(key)})
				return
			}
			if failed != "" {
				botsideText(app, kit.Fixed(failed), sz.Meta, botsideError, s.Wrap(true))
			}
			for _, g := range shown {
				botsideRow(app, m, g)
			}
		})
	})
}

func botsideRow(app *state.App, m *Model, g BotGroup) {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.NoShrink(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		main := ui.Row().Style(
			s.Grow(1), s.MinWidth(0), s.Gap(12), s.Align(s.Center), s.Padding(12, 8), s.Radius(8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Key("botside-group-row:" + g.ID).Role(ui.RoleButton).Label(g.Name).Focusable().OnHover(hovered.Set)
		open := func() { botsideOpenGroup(app, m, g.ID) }
		main.OnClick(open).OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
				return false
			}
			open()
			return true
		})
		main.ContextMenu(func(menu *ui.Menu) { botsideFillMenu(menu, groupMenuItems(app, m, g)) })
		main.Children(func() {
			groupFace(app, m, g, 48)
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
				botsideText(app, kit.Fixed(g.Name), sz.Title, botsideInk, s.FontWeight(s.Semibold), s.SingleLine(true))
				ui.Row().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(4), s.Align(s.Center)).Children(func() {
					botsideText(app, func() string { return botsideLine(g) }, sz.Meta, botsideMuted, s.SingleLine(true), s.MinWidth(0))
					if g.Writing {
						botsideDots(app)
					}
				})
			})
		})
		kit.MoreMenu(app, "botside-group-menu:"+g.ID, btf("botside.groupActions"), func() []kit.MenuAction { return groupMenuItems(app, m, g) })
	})
}

func botsideFillMenu(menu *ui.Menu, items []kit.MenuAction) {
	for _, item := range items {
		row := menu.Item(item.Label).Disabled(item.Disabled)
		if item.Danger {
			row.Danger()
		}
		if item.Run != nil {
			row.OnClick(item.Run)
		}
	}
}
