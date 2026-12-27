package shell

import (
	"fmt"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type guideAction struct {
	id      string
	label   string
	strokes []string
}

type guideGroup struct {
	category string
	actions  []guideAction
}

func guideCategory(row keys.Row) string {
	id := row.ID
	switch {
	case id == "kanban.open" || id == "automations.open" || id == "workItems.open":
		return "Views"
	case strings.HasPrefix(id, "focus."):
		return "Navigation"
	case strings.HasPrefix(id, "inbox.") || strings.HasPrefix(id, "attention."):
		return "Attention"
	case strings.HasPrefix(id, "chat.tab.") || strings.HasPrefix(id, "chat.session."):
		return "Sessions"
	case strings.HasPrefix(id, "chat.fork.") || strings.HasPrefix(id, "task."):
		return "Tasks"
	case strings.HasPrefix(id, "settings.") || id == "workspace.filesToggle":
		return "Tools"
	}
	return row.Category
}

func groupGuide(snap *keys.Snapshot, strokes map[string][]string) []guideGroup {
	var groups []guideGroup
	for _, row := range snap.Rows {
		if len(strokes[row.ID]) == 0 {
			continue
		}
		category := guideCategory(row)
		at := slices.IndexFunc(groups, func(group guideGroup) bool { return group.category == category })
		if at < 0 {
			at = len(groups)
			groups = append(groups, guideGroup{category: category})
		}
		groups[at].actions = append(groups[at].actions, guideAction{id: row.ID, label: bindingLabel(row), strokes: strokes[row.ID]})
	}
	return groups
}

func prefixGuide(app *state.App, reg *feature.Registry, snap *keys.Snapshot) []guideGroup {
	surface := keys.CurrentSurface(app, reg)
	best := map[string]keys.Command{}
	var order []string
	for _, cmd := range keys.LiveCommands(app, reg, surface) {
		if !cmd.Prefix {
			continue
		}
		for _, stroke := range cmd.Chords {
			held, seen := best[stroke]
			if !seen {
				order = append(order, stroke)
			}
			if !seen || cmd.Rank(surface) < held.Rank(surface) {
				best[stroke] = cmd
			}
		}
	}
	strokes := map[string][]string{}
	for _, stroke := range order {
		id := best[stroke].ID
		strokes[id] = append(strokes[id], stroke)
	}
	return groupGuide(snap, strokes)
}

func followUp(chord string) (string, bool) {
	stroke, ok := strings.CutPrefix(chord, "cmd+")
	return stroke, ok && stroke != "" && !strings.Contains(stroke, "+")
}

func directGuide(app *state.App, reg *feature.Registry, snap *keys.Snapshot) []guideGroup {
	direct, prefixed := keys.Reach(app, reg, keys.CurrentSurface(app, reg))
	strokes := map[string][]string{}
	for _, row := range snap.Rows {
		if !direct[row.ID] {
			continue
		}
		var found []string
		for _, chord := range row.Keys {
			if stroke, ok := followUp(chord); ok {
				found = append(found, stroke)
			}
		}
		if len(found) > 2 {
			found = []string{found[0] + "-" + found[len(found)-1]}
		}
		strokes[row.ID] = found
	}
	groups := groupGuide(snap, strokes)
	if stroke, ok := followUp(snap.PrefixKey()); ok && len(prefixed) > 0 {
		more := guideAction{id: "prefix.moreCommands", label: i18n.T("shell.guideMore"), strokes: []string{stroke}}
		at := slices.IndexFunc(groups, func(group guideGroup) bool { return group.category == "Global" })
		if at < 0 {
			at = len(groups)
			groups = append(groups, guideGroup{category: "Global"})
		}
		groups[at].actions = append(groups[at].actions, more)
	}
	return groups
}

func splitGuide(groups []guideGroup) (left, right []guideGroup) {
	height := func(groups []guideGroup) (rows int) {
		for _, group := range groups {
			rows += len(group.actions) + 1
		}
		return rows
	}
	at := 0
	for at < len(groups) && height(groups[:at])*2 < height(groups) {
		at++
	}
	return groups[:at], groups[at:]
}

func keyGuideOverlay(app *state.App, reg *feature.Registry, store *keys.Store) {
	sz := kit.Type(app)
	active := ui.Current().WindowActive()
	ui.Watch(active.Get, func(on, _ bool) {
		if !on {
			store.ReleaseHold()
		}
	})
	ui.DynamicOn(func() string {
		snap := store.SnapSignal().Get()
		where := fmt.Sprintf("%d:%s:%s:%s", snap.Rev, store.SurfaceSignal().Get(), app.Page.Get(), app.Selected.Get())
		armed := store.ArmedSignal().Get()
		switch {
		case store.HeldSignal().Get():
			return "held:" + where
		case armed && store.GuideSignal().Get():
			return "guide:" + where
		}
		ids := fmt.Sprintf("%v", armed)
		for _, entry := range store.Entries().Get() {
			ids += fmt.Sprintf(":%d", entry.ID)
		}
		if ids == "false" {
			return ""
		}
		return "line:" + ids
	}, func(mode string) {
		snap := store.Snapshot()
		switch {
		case strings.HasPrefix(mode, "held:"):
			guidePanel(app, sz, i18n.Peek("shell.heldTitle"), i18n.Peek("shell.heldRelease"), directGuide(app, reg, snap), nil)
		case strings.HasPrefix(mode, "guide:"):
			guidePanel(app, sz, fmt.Sprintf(i18n.Peek("shell.prefixGuideTitle"), snap.PrefixKey()), i18n.Peek("shell.prefixGuideEsc"),
				prefixGuide(app, reg, snap), func(stroke string) { keys.RunPrefixStroke(app, reg, stroke) }).
				OnPressOutside(store.Disarm)
		case mode != "":
			hudLines(app, sz, store, snap)
		}
	})
}

func guideCorner(app *state.App) s.Attr {
	return s.Of(
		s.Position(s.Absolute), s.Left(12), s.ZIndex(40),
		s.Bottom(func() float32 {
			if app.SidebarOpen.Get() {
				return 76
			}
			return 8
		}),
		s.Radius(12), s.BorderWidth(1),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Shadow(popoverShadow(app)),
	)
}

func popoverShadow(app *state.App) s.BoxShadow {
	alpha := float32(0.5)
	if !app.Palette.Peek().Dark {
		alpha = 0.12
	}
	return s.BoxShadow{Y: 8, Blur: 28, Color: s.RGBA(0, 0, 0, alpha)}
}

func monoText(app *state.App, sz theme.TypeScale, text string, color func(theme.Palette) s.Color) ui.Element {
	return ui.Text(text).Style(
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func accentInk(p theme.Palette) s.Color { return p.Accent }
func plainInk(p theme.Palette) s.Color  { return p.Ink }
func mutedInk(p theme.Palette) s.Color  { return p.Muted }

func guidePanel(app *state.App, sz theme.TypeScale, title, hint string, groups []guideGroup, run func(stroke string)) ui.Element {
	size := ui.Current().Size()
	left, right := splitGuide(groups)
	column := func(groups []guideGroup) {
		ui.Column().Style(s.Width(177), s.MinWidth(0), s.Shrink(1)).Children(func() {
			for _, group := range groups {
				ui.Column().Style(s.Width(s.Fill), s.PaddingBottom(8)).Children(func() {
					monoText(app, sz, categoryName(group.category), accentInk)
					for _, action := range group.actions {
						guideRow(app, sz, action, run)
					}
				})
			}
		})
	}
	return ui.Column().Style(
		guideCorner(app), s.Width(400), s.MaxWidth(func() float32 { return size.Get().Width - 24 }),
		s.MaxHeight(func() float32 { return min(size.Get().Height*0.38, 320) }), s.Padding(12, 16),
	).KeepFocus().Key("key-guide").Role(ui.RoleStatus).Label(title).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.NoShrink(true), s.Gap(8), s.PaddingBottom(8)).Children(func() {
			monoText(app, sz, title, accentInk).Style(s.Grow(1), s.MinWidth(0))
			monoText(app, sz, hint, mutedInk).Style(s.NoShrink(true))
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Shrink(1)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
				column(left)
				column(right)
			})
		})
	})
}

func guideRow(app *state.App, sz theme.TypeScale, action guideAction, run func(stroke string)) {
	hovered := ui.NewSignal(false)
	texts := make([]string, len(action.strokes))
	for i, stroke := range action.strokes {
		texts[i] = keys.StrokeText(stroke)
	}
	row := ui.Row().Style(
		s.Width(s.Fill), s.Gap(8), s.Align(s.Start), s.Padding(1, 0),
		s.Background(func() s.Color {
			if run != nil && hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key("key-guide:" + action.id).Children(func() {
		monoText(app, sz, strings.Join(texts, "/"), accentInk).Style(
			s.NoShrink(true), s.MinWidth(func() float32 { return sz.Mono() * 0.6 * 3 }),
		)
		monoText(app, sz, action.label, plainInk).Style(s.Grow(1), s.Shrink(1), s.MinWidth(0))
	})
	if run != nil {
		row.OnHover(hovered.Set).OnClick(func() { run(action.strokes[0]) }).Role(ui.RoleButton).Label(action.label).Style(s.Cursor(s.CursorPointer))
	}
}

func hudLines(app *state.App, sz theme.TypeScale, store *keys.Store, snap *keys.Snapshot) {
	line := func(rest string) {
		ui.Row().Style(s.PaddingBottom(2)).Children(func() {
			monoText(app, sz, snap.PrefixKey(), accentInk).Style(s.NoShrink(true))
			monoText(app, sz, rest, plainInk).PreserveSpaces()
		})
	}
	hud := ui.Column().Style(guideCorner(app), s.Padding(8, 16)).Role(ui.RoleStatus).Children(func() {
		for _, entry := range store.Entries().Peek() {
			if row, ok := snap.ByID[entry.Action]; ok {
				line(" + " + entry.Stroke + " → " + bindingLabel(row))
			}
		}
		if store.Armed() {
			line(" ⋯")
		}
	})
	if store.Armed() {
		hud.OnPressOutside(store.Disarm)
	}
}
