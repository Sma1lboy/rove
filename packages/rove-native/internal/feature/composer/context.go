package composer

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/meter"
	"rove-native/internal/state"
)

func (sc *composerState) fetchContext(taskID string) {
	if taskID == "" || !sc.app.IsOpen() {
		return
	}
	run := sc.contextRun.Add(1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var first meter.Reply
		err := sc.do(ctx, "context.usage", map[string]any{"taskId": taskID, "tabId": tabID, "probe": false}, &first)
		if err != nil {
			return
		}
		sc.dispatch(func() {
			if sc.contextRun.Load() != run || sc.taskID != taskID {
				return
			}
			sc.contextSig.Set(first.Meter)
		})
		for ask := 0; ask <= 20; ask++ {
			if ask > 0 {
				time.Sleep(2 * time.Second)
			}
			if sc.contextRun.Load() != run {
				return
			}
			ctx2, cancel2 := context.WithTimeout(context.Background(), 15*time.Second)
			var reply meter.Reply
			err := sc.do(ctx2, "context.usage", map[string]any{"taskId": taskID, "tabId": tabID, "probe": true, "background": true}, &reply)
			cancel2()
			if err != nil {
				return
			}
			sc.dispatch(func() {
				if sc.contextRun.Load() != run || sc.taskID != taskID {
					return
				}
				if reply.Meter == nil {
					return
				}
				if meter.LosesBreakdown(reply.Meter, sc.contextSig.Peek()) {
					return
				}
				sc.contextSig.Set(reply.Meter)
			})
			if !reply.Probing {
				return
			}
		}
	}()
}

func contextTone(app *state.App, percent float64) s.Color {
	p := app.Palette.Get()
	if percent >= 90 {
		return p.Error
	}
	if percent >= 70 {
		return p.Warning
	}
	return p.Ink
}

func percentText(n float64) string {
	if n > 0 && n < 0.1 {
		return "<0.1%"
	}
	if n < 10 {
		return fmt.Sprintf("%.1f%%", n)
	}
	return fmt.Sprintf("%.0f%%", n)
}

func contextLabel(row meter.Row) string {
	key := "composer.contextPart." + row.Key
	if i18n.Has(i18n.Current(), key) {
		return i18n.T(key)
	}
	if row.Label != "" {
		return row.Label
	}
	return row.Key
}

func contextSummary(m *meter.Meter) string {
	if m == nil {
		return ""
	}
	used := meter.TokensText(m.Used)
	if m.Approximate {
		used = "~" + used
	}
	if m.Percent == nil {
		return strings.ReplaceAll(i18n.Peek("composer.contextUsedTokens"), "{tokens}", used)
	}
	return strings.ReplaceAll(i18n.Peek("composer.contextUsed"), "{percent}", percentText(*m.Percent))
}

func contextCapacity(m *meter.Meter) string {
	if m == nil || m.Window == nil {
		return ""
	}
	used := meter.TokensText(m.Used)
	if m.Approximate {
		used = "~" + used
	}
	return used + " / " + meter.TokensText(*m.Window)
}

func contextNote(m *meter.Meter, engine string) string {
	if m == nil || !meter.Detailed(m) {
		return ""
	}
	if engine == "" {
		engine = "engine"
	}
	key := "composer.contextReported"
	if m.Estimated {
		key = "composer.contextEstimated"
	}
	return strings.ReplaceAll(i18n.Peek(key), "{engine}", engine)
}

func drawContextRing(p *ui.Painter, r ui.Rect, app *state.App, m *meter.Meter) {
	if m == nil || m.Percent == nil {
		return
	}
	percent := meter.Share(m)
	pal := app.Palette.Peek()
	tone := pal.Ink
	if percent >= 90 {
		tone = pal.Error
	} else if percent >= 70 {
		tone = pal.Warning
	}
	meter.DrawRing(p, r, percent, tone)
}

func contextChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		m := sc.contextSig.Get()
		return m != nil && m.Percent != nil
	}, func() {
		active := func() bool { return sc.contextOpen.Get() }
		label := func() string {
			pct := int(math.Round(meter.Share(sc.contextSig.Peek())))
			return strings.ReplaceAll(i18n.T("composer.contextOpen"), "{percent}", fmt.Sprintf("%d", pct))
		}
		var ring ui.Element
		btn := ui.Button("").Key("composer-context").Label(label).Tooltip(label).
			KeepFocus().
			OnClick(func() {
				if sc.contextOpen.Peek() {
					sc.contextOpen.Set(false)
					return
				}
				sc.closeMenus()
				sc.contextOpen.Set(true)
			}).
			Style(iconToolStyle(app), s.Background(func() s.Color {
				if active() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			})).Children(func() {
			ring = ui.Box().Style(s.Width(18), s.Height(18)).
				Draw(func(p *ui.Painter, r ui.Rect) {
					drawContextRing(p, r, app, sc.contextSig.Peek())
				})
		})
		ui.Effect(func() {
			sc.contextSig.Get()
			ui.AfterFrame(func() {
				if ring.Valid() {
					ring.Repaint()
				}
			})
		})
		ui.PopoverBase(btn, sc.contextOpen, func(panel ui.Element) {
			popoverPanel(app, panel)
			ui.Column().Style(s.Width(s.Fill), s.Padding(4, 8, 4, 8), s.Gap(8)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Baseline), s.Gap(8)).Children(func() {
					ui.Text(func() string { return contextSummary(sc.contextSig.Get()) }).Style(
						s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string { return contextCapacity(sc.contextSig.Get()) }).Style(
						s.FontSize(typeScale(app).Meta), s.Shrink(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				ui.Box().Style(
					s.Width(s.Fill), s.Height(6), s.Radius(999), s.Overflow(s.Clip),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				).Children(func() {
					ui.Box().Style(
						s.Height(6), s.Radius(999),
						s.Width(func() s.Length {
							return s.Percent(float32(meter.Share(sc.contextSig.Get())))
						}),
						s.Background(func() s.Color {
							return contextTone(app, meter.Share(sc.contextSig.Get()))
						}),
					)
				})
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(280)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						ui.For(func() []meter.Row {
							m := sc.contextSig.Get()
							if m == nil {
								return nil
							}
							return m.Rows
						}, func(r meter.Row) string { return r.Key }, func(r meter.Row) {
							row := r
							ui.Row().Style(s.Width(s.Fill), s.Height(26), s.Gap(8), s.Align(s.Center)).Children(func() {
								ui.Text(func() string { return contextLabel(row) }).Style(
									s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
								ui.Text(func() string {
									m := sc.contextSig.Get()
									about := ""
									if m != nil && m.Estimated && row.Key != "free" {
										about = "~"
									}
									return about + meter.TokensText(row.Tokens)
								}).Style(
									s.FontSize(typeScale(app).Meta), s.Shrink(0),
									s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
								)
								ui.Text(func() string {
									if row.Deferred {
										return "—"
									}
									m := sc.contextSig.Get()
									if m == nil {
										return ""
									}
									base := m.Used
									if m.Window != nil {
										base = *m.Window
									}
									if base <= 0 {
										return ""
									}
									return percentText(row.Tokens / base * 100)
								}).Style(
									s.FontSize(typeScale(app).Meta), s.Shrink(0), s.Width(48), s.TextAlign(s.End),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							})
						})
					})
				})
				ui.Show(func() bool {
					m := sc.contextSig.Get()
					return !meter.Detailed(m)
				}, func() {
					ui.Text(func() string { return i18n.T("composer.contextProbing") }).Style(
						s.FontSize(typeScale(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
				ui.Text(func() string {
					return contextNote(sc.contextSig.Get(), engineLabel(app, sc, h.TaskID()))
				}).Style(
					s.FontSize(typeScale(app).Meta), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
	}, func() {})
}

func engineLabel(app *state.App, sc *composerState, taskID string) string {
	info := sc.modelSig.Get()
	if info.Name != "" {
		return info.Name
	}
	if info.Engine != "" {
		if e := sc.engineFor(info.Engine); e != nil && e.Name != "" {
			return e.Name
		}
		return info.Engine
	}
	if t, ok := taskByID(app, taskID); ok && t.Engine != nil {
		if t.Engine.Name != "" {
			return t.Engine.Name
		}
		return t.Engine.ID
	}
	return ""
}
