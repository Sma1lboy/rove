package kanban

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

var itoa = strconv.Itoa

func lanes(app *state.App, m *Model, board *Board) {
	group := m.TaskGroupMap()
	cols := ColumnsFor(*board, group, m.TaskExistsMap())
	clear(m.cards)
	ui.Row().Style(
		s.Width(s.Fill), s.Grow(1), s.MinHeight(0), s.Gap(12), s.Padding(0, 24, 16, 24), s.Align(s.Start),
		s.Opacity(func() float32 {
			if m.Stale.Get() {
				return 0.5
			}
			return 1
		}),
		s.Blur(func() float32 {
			if m.Stale.Get() {
				return 1.5
			}
			return 0
		}),
	).Children(func() {
		for _, col := range cols {
			columnView(app, m, col, group)
		}
	})
}

func columnView(app *state.App, m *Model, col Column, group map[string]string) {
	sz := kit.Type(app)
	over := ui.NewSignal(false)
	title := tr("kanban.column." + col.Key)
	ui.Column().Style(
		s.Grow(1), s.Basis(0), s.MinWidth(190), s.MaxHeight(s.Percent(100)), s.Padding(8), s.Radius(12), s.Gap(8),
		s.Background(func() s.Color {
			if over.Get() {
				return app.Palette.Get().AccentSoft
			}
			return app.Palette.Get().Inset.Alpha(0.5)
		}),
	).OnDrop(func(v DragCard, at ui.Point) {
		m.DropIssue(v.ID, col.Key)
	}).OnDragOver(func(v DragCard, in bool) {
		over.Set(in)
	}).Key("kanban-lane:" + col.Key).Label(title).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Box().Style(s.Width(8), s.Height(8), s.Radius(4), s.NoShrink(true), s.Background(func() s.Color { return laneColor(app, col.Key) }))
			ui.Text(title).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(itoa(len(col.Issues)+col.Hidden)).Style(
				s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Box().Style(s.Grow(1))
			if col.Attention > 0 {
				ui.Text(func() string { return fill("kanban.attention", "count", itoa(col.Attention)) }).Style(
					s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
				)
			}
		})
		ui.ScrollView().Style(s.Width(s.Fill), s.MinHeight(0), s.Gap(8)).Children(func() {
			for _, issue := range col.Issues {
				cardView(app, m, col.Key, issue, group)
			}
			if len(col.Issues) == 0 && col.Hidden == 0 {
				muted(app, tr("kanban.columnEmpty"))
			}
			if col.Hidden > 0 {
				muted(app, func() string { return fill("kanban.more", "count", itoa(col.Hidden)) })
			}
		})
	})
}

func laneColor(app *state.App, key string) s.Color {
	pal := app.Palette.Get()
	switch key {
	case "in_progress":
		return pal.Accent
	case "parked":
		return pal.Warning
	case "done":
		return pal.Success
	}
	return pal.Subtle
}

func badge(app *state.App, group string) (string, func() s.Color) {
	switch group {
	case "waiting-on-you":
		return "kanban.waitingOnYou", func() s.Color { return app.Palette.Get().Error }
	case "landing":
		return "kanban.landing", func() s.Color { return app.Palette.Get().Success }
	case "ready-for-review":
		return "kanban.readyForReview", func() s.Color { return app.Palette.Get().Ink }
	case "working":
		return "kanban.working", func() s.Color { return app.Palette.Get().Accent }
	}
	return "", nil
}

func cardView(app *state.App, m *Model, column string, item Issue, group map[string]string) {
	sz := kit.Type(app)
	linkedGroup, label := "", ""
	var tone func() s.Color
	if item.TaskID != "" && (column == "in_progress" || column == "parked") {
		linkedGroup = group[item.TaskID]
		label, tone = badge(app, linkedGroup)
	}
	hovered := ui.NewSignal(false)
	selected := func() bool { return m.Selected.Get() == item.ID }
	subtle := func() s.Color { return app.Palette.Get().Subtle }
	mutedInk := func() s.Color { return app.Palette.Get().Muted }
	pal := app.Palette.Peek()
	m.cards[item.ID] = ui.Column().Style(
		s.Width(s.Fill), s.Padding(8, 12), s.Radius(8), s.Gap(8), s.Cursor(s.CursorPointer), s.NoShrink(true),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			switch {
			case selected():
				return p.Accent
			case linkedGroup == "waiting-on-you":
				return p.Warning
			case hovered.Get():
				return p.LineActive
			}
			return p.Line
		}),
	).OnHover(hovered.Set).Drag(DragCard{ID: item.ID}).DragLook(s.Opacity(1), s.Background(pal.Surface), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(pal.Accent)).OnClick(func() {
		if m.Selected.Peek() == item.ID {
			m.OpenDetail(item)
		} else {
			m.Select(item.ID)
		}
	}).ContextMenu(func(mu *ui.Menu) {
		m.Select(item.ID)
		for _, status := range []string{"open", "doing", "hold", "done"} {
			if status == item.Status {
				continue
			}
			mu.Item(fill("kanban.menu.setStatus", "status", i18nP("kanban.status."+status))).OnClick(func() { m.SetStatus(item.ID, status) })
		}
		mu.Separator()
		mu.Item(i18nP("kanban.deleteIssue")).Danger().OnClick(func() { m.RequestDelete(&item) })
	}).Key("kanban-card:" + itoa(item.ID)).Role(ui.RoleButton).Label(kit.Fixed(item.Title))
	m.cards[item.ID].Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			ui.Text(item.Title).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.LineHeight(1.375), s.Grow(1), s.MinWidth(0), s.Wrap(true),
				s.TextColor(func() s.Color {
					if column == "done" {
						return app.Palette.Get().Muted
					}
					return app.Palette.Get().Ink
				}),
			)
			ui.Text("#"+itoa(item.ID)).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(subtle))
		})
		if body := strings.TrimSpace(item.Body); body != "" {
			ui.Text(body).Style(s.FontSize(sz.Meta), s.LineHeight(1.4), s.Wrap(true), s.MaxLines(2), s.TextColor(mutedInk))
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(item.Created).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.Grow(1), s.TextColor(subtle))
			if label != "" {
				ui.Box().Style(s.Padding(1, 8), s.Radius(999), s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
					ui.Text(tr(label)).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(tone))
				})
			}
		})
	})
}

func pendingCards(app *state.App) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 24), s.Gap(8)).Children(func() {
		for range 6 {
			ui.Box().Style(s.Width(s.Fill), s.Height(56), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().Inset }))
		}
	})
}
