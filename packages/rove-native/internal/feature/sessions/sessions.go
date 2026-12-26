package sessions

import (
	"maps"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Look string

const (
	LookWorking Look = "working"
	LookWaiting Look = "waiting"
	LookPaused  Look = "paused"
	LookError   Look = "error"
	LookDone    Look = "done"
	LookIdle    Look = "idle"
)

func LookOf(t bridge.TaskRow) Look {
	if s := t.RowStatus; s != nil {
		switch s.Kind {
		case "busy", "running":
			return LookWorking
		case "needs-input":
			return LookWaiting
		case "attention":
			if s.Reason == "rate_limited" && s.AutoResumes {
				return LookPaused
			}
			return LookError
		case "unseen":
			return LookDone
		default:
			return LookIdle
		}
	}
	switch t.Group {
	case "waiting-on-you":
		return LookWaiting
	case "working":
		return LookWorking
	case "landing", "ready-for-review":
		return LookDone
	}
	return LookIdle
}

func LookColor(p theme.Palette, look Look) s.Color {
	switch look {
	case LookWorking:
		return p.Info
	case LookWaiting:
		return p.Warning
	case LookError:
		return p.Error
	case LookDone:
		return p.Success
	default:
		return p.Muted
	}
}

func View(app *state.App) {
	collapsed := ui.NewSignalFunc(map[string]bool{}, maps.Equal)
	items := func() []Item { return Build(app.Tasks.Get(), collapsed.Get()) }
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.List(items, func(it Item) string { return it.Key }, func(it Item, _ ui.ListRow) {
			if it.Kind == KindGroup {
				groupRow(app, it, collapsed)
				return
			}
			taskRow(app, it)
		}).RowHeight(32).Overscan(4).Label(func() string { return i18n.T("sessions.listLabel") }).Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.empty") }).Style(s.FontSize(13), s.Padding(12, 16), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
	})
}

func groupRow(app *state.App, it Item, collapsed *ui.Signal[map[string]bool]) {
	group := it.Group
	hovered := ui.NewSignal(false)
	ui.Box().Style(s.Height(32), s.Padding(4, 8)).Children(func() {
		ui.Row().Style(
			s.Height(24), s.Radius(8), s.Padding(0, 8), s.Gap(6), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if hovered.Get() {
					return p.Sidebar.Mix(p.Ink, 0.07)
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).Key("group:" + group).Role(ui.RoleButton).Label(it.Label).Expanded(func() bool {
			return !collapsed.Get()[group]
		}).OnClick(func() {
			collapsed.Update(func(m map[string]bool) map[string]bool {
				next := maps.Clone(m)
				if next == nil {
					next = map[string]bool{}
				}
				next[group] = !next[group]
				return next
			})
		}).Children(func() {
			ui.Text(it.Label).Style(
				s.FontSize(13), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Show(func() bool { return collapsed.Get()[group] }, func() {
				chevron([][2]float32{{4.5, 3}, {8, 6}, {4.5, 9}})
			}, func() {
				chevron([][2]float32{{3, 4.5}, {6, 8}, {9, 4.5}})
			})
		})
	})
}

func chevron(pts [][2]float32) {
	ui.Box().Style(s.Width(12), s.Height(12)).Draw(func(p *ui.Painter, r ui.Rect) {
		scaled := make([][2]float32, len(pts))
		for i, pt := range pts {
			scaled[i] = [2]float32{r.X + pt[0], r.Y + pt[1]}
		}
		p.StrokePolyline(scaled, 1.4, s.Palette.TextMuted)
	})
}

func taskRow(app *state.App, it Item) {
	find := func() (bridge.TaskRow, bool) {
		for _, t := range app.Tasks.Get() {
			if t.ID == it.ID {
				return t, true
			}
		}
		return bridge.TaskRow{}, false
	}
	name := func() string {
		if t, ok := find(); ok {
			return t.Name()
		}
		return ""
	}
	look := func() Look {
		if t, ok := find(); ok {
			return LookOf(t)
		}
		return LookIdle
	}
	selected := func() bool { return app.Selected.Get() == it.ID }
	hovered := ui.NewSignal(false)
	ui.Box().Style(s.Height(32), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(32), s.Radius(8), s.Padding(4, 6, 4, 8), s.Gap(8), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if selected() {
					if hovered.Get() {
						return p.Menu.Mix(p.Ink, 0.07)
					}
					return p.Menu
				}
				if hovered.Get() {
					return p.Sidebar.Mix(p.Ink, 0.07)
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).Key("session:" + it.ID).Role(ui.RoleButton).Label(name).OnClick(func() {
			app.Select(it.ID)
		}).Children(func() {
			ui.Box().Style(s.Width(16), s.Height(16), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(8), s.Height(8), s.Radius(4),
					s.Background(func() s.Color { return LookColor(app.Palette.Get(), look()) }),
				)
			})
			ui.Text(name).Style(
				s.FontSize(15), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}
