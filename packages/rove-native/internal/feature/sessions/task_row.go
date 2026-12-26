package sessions

import (
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func taskRow(app *state.App, ctx *ui.Context, it Item, collapsed *ui.Signal[map[string]bool], engines *ui.Signal[engineIcons], faces *ui.Signal[botFaces], machines *ui.Signal[[]machineInfo], a *actions) {
	sz := sessionType(app)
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
	namePeek := func() string {
		if t, ok := findPeek(); ok {
			return t.Name()
		}
		return ""
	}
	name := func() string {
		if t, ok := find(); ok {
			return t.Name()
		}
		return ""
	}
	lookPeek := func() Look {
		if t, ok := findPeek(); ok {
			return LookOf(t)
		}
		return LookIdle
	}
	running := func() bool {
		t, ok := find()
		return ok && t.RowStatus != nil && t.RowStatus.Kind == "running"
	}
	runningPeek := func() bool {
		t, ok := findPeek()
		return ok && t.RowStatus != nil && t.RowStatus.Kind == "running"
	}
	sincePeek := func() float64 {
		if t, ok := findPeek(); ok && t.RowStatus != nil {
			return t.RowStatus.Since
		}
		return 0
	}
	selected := func() bool { return app.Page.Get() == "" && app.Selected.Get() == it.ID }
	stale := func() bool {
		t, ok := find()
		return ok && machineOffline(machines.Get(), t)
	}
	cloud := func() string {
		if t, ok := find(); ok {
			return cloudLabel(machines.Get(), t)
		}
		return ""
	}
	hovered := ui.NewSignal(false)
	rowH := float32(it.Height)
	ui.Box().Style(s.Height(rowH), s.Padding(0, 8)).Children(func() {
		ui.Row().Style(
			s.Height(rowH), s.Radius(8), s.Padding(0, 6, 0, 8), s.Gap(8), s.Align(s.Center),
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
		).OnHover(hovered.Set).ContextMenu(taskMenu(app, a, it)).
			OnClick(func() {
				app.Select(it.ID)
				keys.FocusSurface(app, keys.SurfaceSidebar)
			}).
			Key("session:" + it.ID).Role(ui.RoleButton).Label(name).
			Description(func() string {
				t, ok := find()
				if !ok {
					return ""
				}
				parts := []string{statusLabel(LookOf(t))}
				if isBotRow(t) {
					if line := botLineOf(t, LookOf(t)); line.Text != "" {
						parts = append(parts, line.Text)
					}
					if line := botLineOf(t, LookOf(t)); line.Unread {
						parts = append(parts, i18n.T("sessions.unread"))
					}
				}
				return strings.Join(parts, " · ")
			}).Children(func() {
			if it.Guides != "" {
				guides(app, it.Guides, it.Height)
			}
			ui.Dynamic(func() {
				iconsMap := engines.Get()
				facesMap := faces.Get()
				t, ok := find()
				if !ok {
					engineBadge(app, iconsMap, nil, true)
					return
				}
				switch {
				case isBotRow(t):
					botAvatar(app, facesMap, t, LookOf(t))
				case isConversationRow(t):
					botAvatarSmall(app, facesMap, t)
				default:
					engineBadge(app, iconsMap, t.Engine, t.Engine == nil || t.Engine.ID == "")
				}
			})
			isBot := func() bool {
				t, ok := find()
				return ok && isBotRow(t)
			}
			ui.Show(isBot, func() {
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(0)).Children(func() {
					rowTitle(app, ctx, sz, name, namePeek, running, runningPeek, stale, false)
					ui.Dynamic(func() {
						t, ok := find()
						if !ok {
							return
						}
						line := botLineOf(t, LookOf(t))
						if line.Text == "" && line.Trouble == "" {
							ui.Box()
							return
						}
						ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
							if line.Trouble != "" {
								icons.Icon("alert-triangle").Style(
									s.Width(12), s.Height(12), s.NoShrink(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
								)
							}
							ui.Text(line.Text).Style(
								s.FontSize(sz.Meta()), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
								s.TextColor(func() s.Color {
									p := app.Palette.Get()
									if line.Kind == "working" {
										return p.Accent
									}
									return p.Subtle
								}),
							)
						})
					})
				})
			}, func() {
				rowTitle(app, ctx, sz, name, namePeek, running, runningPeek, stale, true)
			})
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				if it.Level > MaxRowDepth {
					ui.Text(fmt.Sprintf("%d", it.Level)).Style(
						s.FontSize(sz.Meta()),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				if it.ChildCount > 0 {
					foldToggle(app, it, collapsed, hovered)
				}
				ui.Show(func() bool {
					t, ok := find()
					return ok && t.Pinned && !isBotRow(t)
				}, func() {
					icons.Icon("pin").Style(s.Width(17), s.Height(17), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}, func() {})
				cloudMark(app, cloud)
				ui.Show(isBot, func() {
					ui.Show(func() bool {
						t, ok := find()
						return ok && botUnread(t)
					}, func() {
						ui.Box().Style(
							s.Width(8), s.Height(8), s.Radius(4),
							s.Background(func() s.Color { return app.Palette.Get().Error }),
						).Label(func() string { return i18n.T("sessions.unread") })
					}, func() {})
				}, func() {
					statusDots(app, ctx, lookPeek, sincePeek, 11, 3, 1)
				})
			})
		})
	})
}

func rowTitle(app *state.App, ctx *ui.Context, sz theme.TypeScale, name func() string, namePeek func() string, running func() bool, runningPeek func() bool, stale func() bool, grow bool) {
	ui.Show(running, func() {
		shimmer := ui.Box().Style(
			s.Height(20),
			s.TextColor(func() s.Color {
				_ = name()
				_ = running()
				return app.Palette.Get().Ink
			}),
		)
		if grow {
			shimmer.Style(s.Grow(1), s.MinWidth(0))
		} else {
			shimmer.Style(s.MaxWidth(s.Percent(100)))
		}
		shimmer.Draw(func(p *ui.Painter, r ui.Rect) {
			text := namePeek()
			if text == "" {
				return
			}
			attrs := s.Of(s.FontSize(sz.Title()), s.SingleLine(true))
			layout := p.ShapeText(text, attrs, r.W)
			y := r.Y + (r.H-layout.Height)/2
			pal := app.Palette.Peek()
			ink, accent := pal.Ink, pal.Accent
			if p.ReduceMotion() || (ctx != nil && ctx.WindowHidden().Peek()) || r.Intersect(p.Visible()).Empty() {
				p.Text(layout, r.X, y, ink)
				return
			}
			nowMs := p.Now().UnixMilli()
			phase := float64(nowMs%2200) / 2200.0
			center := 1.15 - phase*1.3
			total := utf8.RuneCountInString(text)
			if total < 1 {
				total = 1
			}
			p.TextColored(layout, r.X, y, ink, func(cluster int) (s.Color, bool) {
				pos := float64(cluster) / float64(total-1+max(1-int(total/2), 0))
				if pos > 1 {
					pos = 1
				}
				d := math.Abs(pos - center)
				if d > 0.12 {
					return ink, false
				}
				mix := float32(1 - d/0.12)
				return ink.Mix(accent, mix), true
			})
			next := 80 - (nowMs % 80)
			if next <= 0 {
				next = 80
			}
			p.RepaintAfter(time.Duration(next) * time.Millisecond)
		})
	}, func() {
		ink := func() s.Color {
			if stale() {
				return app.Palette.Get().Subtle
			}
			return app.Palette.Get().Ink
		}
		if grow {
			ui.Text(name).Style(
				s.FontSize(sz.Title()), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(ink),
			)
			return
		}
		ui.Text(name).Style(
			s.FontSize(sz.Title()), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(ink),
		)
	})
}

func guides(app *state.App, spec string, height int) {
	ui.Row().Style(s.Height(float32(height)), s.Gap(0), s.MarginRight(-4)).Children(func() {
		for i := 0; i < len(spec); i++ {
			kind := spec[i]
			ui.Box().Style(s.Width(12), s.Height(float32(height)), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
				color := app.Palette.Peek().LineActive
				if kind == 'b' {
					return
				}
				h := r.H
				mid := h / 2
				if kind == 'e' {
					p.Fill(ui.Rect{X: r.X + 4, Y: r.Y, W: 1, H: max(0, mid-2)}, color, 0)
					p.Fill(ui.Rect{X: r.X + 4, Y: r.Y + mid - 2, W: 1, H: 1}, color, 0)
					p.Fill(ui.Rect{X: r.X + 5, Y: r.Y + mid - 1, W: 1, H: 1}, color, 0)
					p.Fill(ui.Rect{X: r.X + 6, Y: r.Y + mid - 1, W: 6, H: 1}, color, 0)
					return
				}
				p.Fill(ui.Rect{X: r.X + 4, Y: r.Y, W: 1, H: h}, color, 0)
			})
		}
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
		s.Width(24), s.Height(24), s.MarginLeft(-4), s.MarginRight(-4),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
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
				ui.Text(fmt.Sprintf("%d", it.ChildCount)).Style(s.Font("monospace"), s.FontSize(sessionType(app).Meta()), s.TextColor(foldColor))
				icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(foldColor))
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
