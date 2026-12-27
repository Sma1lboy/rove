package sessions

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type PaneInfo struct {
	TaskID string
	TabID  string
	LeafID string
	Label  string
	Active bool
}

var (
	paneSource func(app *state.App, r *feature.Registry, taskIDs []string) map[string][]PaneInfo
	paneSelect func(app *state.App, r *feature.Registry, taskID, tabID, leafID string)
	paneRename func(app *state.App, r *feature.Registry, taskID, tabID, leafID string)
	paneClose  func(app *state.App, r *feature.Registry, taskID, tabID, leafID string)
)

func SetPaneHooks(
	source func(app *state.App, r *feature.Registry, taskIDs []string) map[string][]PaneInfo,
	selectPane func(app *state.App, r *feature.Registry, taskID, tabID, leafID string),
	renamePane func(app *state.App, r *feature.Registry, taskID, tabID, leafID string),
	closePane func(app *state.App, r *feature.Registry, taskID, tabID, leafID string),
) {
	paneSource, paneSelect, paneRename, paneClose = source, selectPane, renamePane, closePane
}

func withSplitPanes(items []Item, app *state.App, reg *feature.Registry) []Item {
	if paneSource == nil {
		return items
	}
	taskIDs := make([]string, 0, len(items))
	for _, it := range items {
		if it.Kind == KindTask {
			taskIDs = append(taskIDs, it.ID)
		}
	}
	if len(taskIDs) == 0 {
		return items
	}
	panes := paneSource(app, reg, taskIDs)
	if len(panes) == 0 {
		return items
	}
	out := make([]Item, 0, len(items)+8)
	for _, it := range items {
		out = append(out, it)
		if it.Kind != KindTask {
			continue
		}
		for _, p := range panes[it.ID] {
			out = append(out, Item{
				Key:    "pane:" + p.TaskID + ":" + p.TabID + ":" + p.LeafID,
				Kind:   KindPane,
				Label:  p.Label,
				Group:  it.Group,
				ID:     p.TabID,
				TaskID: p.TaskID,
				TabID:  p.TabID,
				LeafID: p.LeafID,
				Active: p.Active,
				Depth:  min(it.Depth+1, MaxRowDepth),
				Height: 28,
			})
		}
	}
	assignGuides(out)
	return out
}

func paneRow(app *state.App, it Item, reg *feature.Registry, sz theme.TypeScale) {
	hovered := ui.NewSignal(false)
	active := it.Active
	rowH := float32(it.Height)
	left := float32(6)
	ui.Box().Style(s.Height(rowH), s.Padding(0, 8)).Children(func() {
		row := ui.Row().Style(
			s.Height(rowH), s.Radius(6), s.Padding(0, 6, 0, left), s.Gap(8), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).
			OnClick(func() {
				if paneSelect != nil {
					paneSelect(app, reg, it.TaskID, it.TabID, it.LeafID)
				}
			}).
			Key("session-pane:" + it.TaskID + ":" + it.TabID + ":" + it.LeafID).
			Role(ui.RoleButton).
			Label(it.Label)
		row.PopoverMenu(func(mu *ui.Menu) {
			mu.Item(i18n.Peek("workspace.renamePane")).OnClick(func() {
				if paneRename != nil {
					paneRename(app, reg, it.TaskID, it.TabID, it.LeafID)
				}
			})
			mu.Item(i18n.Peek("workspace.closePane")).OnClick(func() {
				if paneClose != nil {
					paneClose(app, reg, it.TaskID, it.TabID, it.LeafID)
				}
			})
		})
		row.Children(func() {
			if it.Guides != "" {
				guides(app, it.Guides, it.Height)
			}
			ui.Text(it.Label).Style(
				s.FontSize(sz.Meta), s.SingleLine(true), s.Grow(1), s.MinWidth(0), s.Shrink(1),
				s.TextColor(func() s.Color {
					if active {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		})
	})
}
