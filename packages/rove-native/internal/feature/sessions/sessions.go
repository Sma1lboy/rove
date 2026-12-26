package sessions

import (
	"fmt"
	"maps"
	"math"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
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

func View(app *state.App, _ *feature.Registry) {
	collapsed := ui.NewSignalFunc(map[string]bool{}, maps.Equal)
	metas := watchMeta(app)
	engines := watchEngines(app)
	a := newActions(app, ui.Current(), collapsed)
	items := func() []Item { return Build(app.Tasks.Get(), metas.Get(), collapsed.Get()) }
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Box().Style(s.Height(4))
		ui.List(items, func(it Item) string { return it.Key }, func(it Item, _ ui.ListRow) {
			if it.Kind == KindGroup {
				groupRow(app, it, collapsed)
				return
			}
			taskRow(app, it, collapsed, metas, engines, a)
		}).RowHeight(32).Overscan(4).Label(func() string { return i18n.T("sessions.listLabel") }).Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.empty") }).Style(
				s.FontSize(12), s.Padding(12, 8),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
	renameDialog(a)
}

func groupRow(app *state.App, it Item, collapsed *ui.Signal[map[string]bool]) {
	group := it.Group
	hovered := ui.NewSignal(false)
	ui.Box().Style(s.Height(32), s.Padding(4, 8), s.Cursor(s.CursorPointer)).
		OnHover(hovered.Set).Key("group:" + group).Role(ui.RoleButton).Label(it.Label).
		Expanded(func() bool { return !collapsed.Get()[group] }).
		OnClick(func() {
			collapsed.Update(func(m map[string]bool) map[string]bool {
				next := maps.Clone(m)
				if next == nil {
					next = map[string]bool{}
				}
				next[group] = !next[group]
				return next
			})
		}).Children(func() {
		ui.Row().Style(
			s.Height(24), s.Padding(0, 8), s.Gap(4), s.Align(s.Center),
		).Children(func() {
			ui.Text(it.Label).Style(
				s.FontSize(12), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.Shrink(1), s.MinWidth(0),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if hovered.Get() {
						return p.Ink
					}
					return p.Subtle
				}),
			)
			ui.Box().Style(s.Width(12), s.Height(12), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Show(func() bool { return collapsed.Get()[group] }, func() {
					icons.Icon("chevron-right").Style(
						s.Width(12), s.Height(12),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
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
		})
	})
}

func taskRow(app *state.App, it Item, collapsed *ui.Signal[map[string]bool], metas *ui.Signal[map[string]Meta], engines *ui.Signal[engineIcons], a *actions) {
	find := func() (bridge.TaskRow, bool) {
		for _, t := range app.Tasks.Get() {
			if t.ID == it.ID {
				return t, true
			}
		}
		return bridge.TaskRow{}, false
	}
	findPeek := func() (bridge.TaskRow, bool) {
		for _, t := range app.Tasks.Peek() {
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
	lookPeek := func() Look {
		if t, ok := findPeek(); ok {
			return LookOf(t)
		}
		return LookIdle
	}
	selected := func() bool { return app.Selected.Get() == it.ID }
	hovered := ui.NewSignal(false)
	desc := func() string {
		parts := []string{statusLabel(look())}
		if metas.Get()[it.ID].Unread {
			parts = append(parts, i18n.T("sessions.unread"))
		}
		return strings.Join(parts, " · ")
	}
	ui.Box().Style(s.Height(32), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(32), s.Radius(8), s.Padding(0, 6, 0, 8), s.Gap(4), s.Align(s.Center),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if selected() {
					return p.Menu
				}
				if hovered.Get() {
					return p.Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).ContextMenu(taskMenu(app, a, it)).Children(func() {
			ui.Row().Style(s.Grow(1), s.Height(s.Fill), s.Gap(8), s.Align(s.Center)).
				OnClick(func() { app.Select(it.ID) }).
				Key("session:" + it.ID).Role(ui.RoleButton).Label(name).Description(desc).
				Children(func() {
					if it.Depth > 1 {
						ui.Row().Style(s.Gap(0)).Children(func() {
							for i := 1; i < it.Depth; i++ {
								ui.Box().Style(s.Width(12), s.Height(24), s.PaddingLeft(4)).Children(func() {
									ui.Box().Style(
										s.Width(1), s.Height(s.Fill),
										s.Background(func() s.Color { return app.Palette.Get().LineActive }),
									)
								})
							}
						})
					}
					ui.Dynamic(func() {
						icons := engines.Get()
						if t, ok := find(); ok {
							engineBadge(app, icons, t.Engine)
						} else {
							engineBadge(app, icons, nil)
						}
					})
					ui.Text(name).Style(
						s.FontSize(14), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
						if it.Level > MaxRowDepth {
							ui.Text(fmt.Sprintf("%d", it.Level)).Style(
								s.FontSize(12),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						}
						ui.Show(func() bool {
							t, ok := find()
							return ok && t.Pinned
						}, func() {
							icons.Icon("pin").Style(
								s.Width(12), s.Height(12),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						}, func() {})
						ui.Show(func() bool { return metas.Get()[it.ID].Unread }, func() {
							ui.Box().Style(
								s.Width(8), s.Height(8), s.Radius(4),
								s.Background(func() s.Color { return app.Palette.Get().Error }),
							).Label(func() string { return i18n.T("sessions.unread") })
						}, func() {})
						ui.Box().Style(
							s.Width(11), s.Height(11),
							s.TextColor(func() s.Color { return LookColor(app.Palette.Get(), look()) }),
						).Draw(func(p *ui.Painter, r ui.Rect) {
							levels := dotLevels(lookPeek())
							const size, gap float32 = 3, 1
							total := size*3 + gap*2
							ox := r.X + (r.W-total)/2
							oy := r.Y + (r.H-total)/2
							color := LookColor(app.Palette.Peek(), lookPeek())
							for i, level := range levels {
								if level <= 0 {
									continue
								}
								col, row := float32(i%3), float32(i/3)
								p.Fill(ui.Rect{
									X: ox + col*(size+gap), Y: oy + row*(size+gap), W: size, H: size,
								}, color.Alpha(level), size/2)
							}
						})
					})
				})
			if it.ChildCount > 0 {
				foldToggle(app, it, collapsed, hovered)
			}
		})
	})
}
func foldToggle(app *state.App, it Item, collapsed *ui.Signal[map[string]bool], rowHover *ui.Signal[bool]) {
	folded := func() bool { return collapsed.Get()[FoldKey(it.ID)] }
	hovered := ui.NewSignal(false)
	foldColor := func() s.Color {
		p := app.Palette.Get()
		if hovered.Get() || rowHover.Get() {
			return p.Ink
		}
		return p.Muted
	}
	ui.Box().Style(
		s.Width(24), s.Height(24), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(func() { toggleFold(collapsed, it.ID) }).
		Key("fold:" + it.ID).Role(ui.RoleButton).
		Label(func() string {
			if folded() {
				return i18n.T("sessions.expandChildren")
			}
			return i18n.T("sessions.collapseChildren")
		}).Expanded(func() bool { return !folded() }).Children(func() {
		ui.Show(folded, func() {
			ui.Row().Style(s.Gap(2), s.Align(s.Center)).Children(func() {
				ui.Text(fmt.Sprintf("%d", it.ChildCount)).Style(
					s.Font("monospace"), s.FontSize(12), s.TextColor(foldColor),
				)
				icons.Icon("chevron-right").Style(
					s.Width(12), s.Height(12), s.TextColor(foldColor),
				)
			})
		}, func() {
			icons.Icon("chevron-down").Style(
				s.Width(12), s.Height(12), s.TextColor(foldColor),
				s.Opacity(func() float32 {
					if rowHover.Get() || hovered.Get() {
						return 1
					}
					return 0
				}),
			)
		})
	})
}

func dotLevels(look Look) [9]float32 {
	var levels [9]float32
	for i := range levels {
		levels[i] = 0.12
	}
	shape := func(dots ...int) {
		for _, i := range dots {
			levels[i] = 1
		}
	}
	switch look {
	case LookWorking:
		dist := [9]float32{1.414, 1, 1.414, 1, 0, 1, 1.414, 1, 1.414}
		for i, d := range dist {
			t := float64(-d * 0.3)
			crest := 0.35 + 0.65*(0.5+0.5*math.Cos(2*math.Pi*t/1.2))
			levels[i] = float32(crest)
		}
	case LookWaiting:
		for i := range levels {
			levels[i] = 1
		}
	case LookPaused:
		shape(0, 3, 6, 2, 5, 8)
	case LookError:
		shape(0, 4, 8, 2, 6)
	case LookDone:
		shape(3, 7, 5, 2)
	case LookIdle:
		shape(1, 2, 5, 8, 7, 6, 3, 0)
		for i := range levels {
			if levels[i] > 0.12 {
				levels[i] = 0.6
			}
		}
	}
	return levels
}
