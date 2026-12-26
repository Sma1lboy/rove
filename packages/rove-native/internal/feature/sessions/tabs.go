package sessions

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type PaneInfo struct {
	TabID  string
	LeafID string
	Label  string
	Active bool
}

var (
	paneSource func(app *state.App, r *feature.Registry, taskID string) []PaneInfo
	paneFocus  func(app *state.App, r *feature.Registry, taskID, tabID, leafID string)
)

func SetPaneHooks(
	source func(app *state.App, r *feature.Registry, taskID string) []PaneInfo,
	focus func(app *state.App, r *feature.Registry, taskID, tabID, leafID string),
) {
	paneSource, paneFocus = source, focus
}

func withWorkspacePanes(items []Item, app *state.App, reg *feature.Registry) []Item {
	if paneSource == nil {
		return items
	}
	out := make([]Item, 0, len(items))
	for _, it := range items {
		out = append(out, it)
		if it.Kind != KindTask {
			continue
		}
		panes := paneSource(app, reg, it.ID)
		for i, pane := range panes {
			out = append(out, Item{
				Key:       "pane:" + it.ID + ":" + pane.TabID + ":" + pane.LeafID,
				Kind:      KindTab,
				Label:     pane.Label,
				Group:     it.Group,
				ID:        pane.LeafID,
				TaskID:    it.ID,
				TabID:     pane.TabID,
				TabIndex:  i,
				TabActive: pane.Active,
				Depth:     min(it.Depth+1, MaxRowDepth),
				Height:    28,
			})
		}
	}
	assignGuides(out)
	return out
}

func paneRow(app *state.App, it Item, reg *feature.Registry, sz theme.TypeScale) {
	hovered := ui.NewSignal(false)
	active := it.TabActive
	rowH := float32(it.Height)
	ui.Box().Style(s.Height(rowH), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(rowH), s.Radius(8), s.Padding(0, 6), s.Gap(0), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).
			OnClick(func() {
				if paneFocus != nil {
					paneFocus(app, reg, it.TaskID, it.TabID, it.ID)
				}
			}).
			Key("session-pane:" + it.TaskID + ":" + it.TabID + ":" + it.ID).
			Role(ui.RoleButton).
			Label(it.Label).
			Children(func() {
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
