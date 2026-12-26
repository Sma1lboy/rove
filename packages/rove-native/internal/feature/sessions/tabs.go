package sessions

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type TabInfo struct {
	ID     string
	Label  string
	Active bool
}

var (
	tabSource func(app *state.App, r *feature.Registry, taskID string) []TabInfo
	tabSelect func(app *state.App, r *feature.Registry, taskID, tabID string)
	tabClose  func(app *state.App, r *feature.Registry, taskID, tabID string)
)

func SetTabHooks(
	source func(app *state.App, r *feature.Registry, taskID string) []TabInfo,
	selectTab func(app *state.App, r *feature.Registry, taskID, tabID string),
	closeTab func(app *state.App, r *feature.Registry, taskID, tabID string),
) {
	tabSource, tabSelect, tabClose = source, selectTab, closeTab
}

func withWorkspaceTabs(items []Item, app *state.App, reg *feature.Registry) []Item {
	if tabSource == nil {
		return items
	}
	out := make([]Item, 0, len(items))
	for _, it := range items {
		out = append(out, it)
		if it.Kind != KindTask {
			continue
		}
		tabs := tabSource(app, reg, it.ID)
		if state.TabStripVisible(app.Prefs.Get().TabStrip, len(tabs)) {
			continue
		}
		for i, tab := range tabs {
			out = append(out, Item{
				Key:       "tab:" + it.ID + ":" + tab.ID,
				Kind:      KindTab,
				Label:     tab.Label,
				Group:     it.Group,
				ID:        tab.ID,
				TaskID:    it.ID,
				TabID:     tab.ID,
				TabIndex:  i,
				TabActive: tab.Active,
				Depth:     min(it.Depth+1, MaxRowDepth),
				Height:    26,
			})
		}
	}
	assignGuides(out)
	return out
}

func tabRow(app *state.App, it Item, reg *feature.Registry, sz theme.TypeScale) {
	hovered := ui.NewSignal(false)
	active := it.TabActive
	rowH := float32(it.Height)
	left := float32(8 + it.Depth*14)
	ui.Box().Style(s.Height(rowH), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(rowH), s.Radius(6), s.Padding(0, 4, 0, left), s.Gap(4), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Menu
				}
				if hovered.Get() {
					return p.Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).
			OnClick(func() {
				func() {
					if tabSelect != nil {
						tabSelect(app, reg, it.TaskID, it.TabID)
					}
				}()
			}).
			Key("session-tab:" + it.TaskID + ":" + it.TabID).
			Role(ui.RoleButton).
			Label(it.Label).
			Children(func() {
				ui.Text(strconv.Itoa(it.TabIndex+1)).Style(
					s.FontSize(sz.Meta), s.NoShrink(true),
					s.TextColor(func() s.Color {
						if active {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Subtle
					}),
				)
				ui.Text(it.Label).Style(
					s.FontSize(sz.Meta), s.SingleLine(true), s.Grow(1), s.MinWidth(0), s.Shrink(1),
					s.TextColor(func() s.Color {
						if active {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Muted
					}),
				)
				ui.Box().Key("session-tab-close:"+it.TaskID+":"+it.TabID).
					Role(ui.RoleButton).
					Label(func() string { return i18n.T("sessions.tabClose") }).
					Tooltip(func() string { return i18n.T("sessions.tabClose") }).
					OnClick(func() {
						func() {
							if tabClose != nil {
								tabClose(app, reg, it.TaskID, it.TabID)
							}
						}()
					}).
					Style(
						s.Width(16), s.Height(16), s.Radius(4), s.NoShrink(true),
						s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
						s.Background(s.Transparent),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					).Children(func() {
					ui.Text("×").Style(
						s.FontSize(sz.Meta), s.LineHeight(1),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			})
	})
}
