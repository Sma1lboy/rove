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
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type contextRow struct {
	Key      string   `json:"key"`
	Tokens   float64  `json:"tokens"`
	Share    *float64 `json:"share"`
	Label    string   `json:"label"`
	Deferred bool     `json:"deferred"`
}

type contextMeter struct {
	Percent     *float64     `json:"percent"`
	Used        float64      `json:"used"`
	Window      *float64     `json:"window"`
	Rows        []contextRow `json:"rows"`
	Approximate bool         `json:"approximate"`
	Estimated   bool         `json:"estimated"`
}

type contextReply struct {
	Meter   *contextMeter `json:"meter"`
	Probing bool          `json:"probing"`
}

func contextDetailed(m *contextMeter) bool {
	if m == nil {
		return false
	}
	n := 0
	for _, r := range m.Rows {
		if r.Share != nil {
			n++
		}
	}
	return n > 1
}

func contextLosesBreakdown(next, kept *contextMeter) bool {
	return !contextDetailed(next) && contextDetailed(kept) && !(next != nil && next.Estimated)
}

func (sc *composerState) fetchContext(taskID string) {
	if taskID == "" || !sc.app.IsOpen() {
		return
	}
	run := sc.contextRun.Add(1)
	tab := sc.tab()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var first contextReply
		err := sc.do(ctx, "context.usage", map[string]any{"taskId": taskID, "tabId": tab, "probe": false}, &first)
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
			var reply contextReply
			err := sc.do(ctx2, "context.usage", map[string]any{"taskId": taskID, "tabId": tab, "probe": true, "background": true}, &reply)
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
				if contextLosesBreakdown(reply.Meter, sc.contextSig.Peek()) {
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

func contextPercent(m *contextMeter) float64 {
	if m == nil || m.Percent == nil {
		return 0
	}
	return math.Max(0, math.Min(100, *m.Percent))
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

func tokensText(n float64) string {
	short := func(v float64, unit string) string {
		x := math.Round(v*10) / 10
		if x == math.Trunc(x) {
			return fmt.Sprintf("%.0f%s", x, unit)
		}
		return fmt.Sprintf("%.1f%s", x, unit)
	}
	if n >= 1_000_000 {
		return short(n/1_000_000, "M")
	}
	if n >= 1000 {
		return short(n/1000, "k")
	}
	return fmt.Sprintf("%.0f", n)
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

func contextLabel(row contextRow) string {
	key := "composer.contextPart." + row.Key
	if i18n.Has(i18n.Current(), key) {
		return i18n.T(key)
	}
	if row.Label != "" {
		return row.Label
	}
	return row.Key
}

func contextSummary(m *contextMeter) string {
	if m == nil {
		return ""
	}
	used := tokensText(m.Used)
	if m.Approximate {
		used = "~" + used
	}
	if m.Percent == nil {
		return strings.ReplaceAll(i18n.Peek("composer.contextUsedTokens"), "{tokens}", used)
	}
	return strings.ReplaceAll(i18n.Peek("composer.contextUsed"), "{percent}", percentText(*m.Percent))
}

func contextCapacity(m *contextMeter) string {
	if m == nil || m.Window == nil {
		return ""
	}
	used := tokensText(m.Used)
	if m.Approximate {
		used = "~" + used
	}
	return used + " / " + tokensText(*m.Window)
}

func contextNote(m *contextMeter, engine string) string {
	if m == nil || !contextDetailed(m) {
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

func strokeArc(p *ui.Painter, cx, cy, rad, width, from, sweep float32, color s.Color) {
	n := int(math.Ceil(float64(math.Abs(float64(sweep))) / (math.Pi / 24)))
	if n < 2 {
		n = 2
	}
	pts := make([][2]float32, n+1)
	for i := 0; i <= n; i++ {
		a := float64(from + sweep*float32(i)/float32(n))
		pts[i] = [2]float32{cx + rad*float32(math.Cos(a)), cy + rad*float32(math.Sin(a))}
	}
	p.StrokePolyline(pts, width, color)
}

func drawContextRing(p *ui.Painter, r ui.Rect, app *state.App, m *contextMeter) {
	if m == nil || m.Percent == nil {
		return
	}
	share := float32(contextPercent(m))
	pCol := app.Palette.Peek()
	tone := pCol.Ink
	if share >= 90 {
		tone = pCol.Error
	} else if share >= 70 {
		tone = pCol.Warning
	}
	cx, cy := r.X+r.W/2, r.Y+r.H/2
	rad := min(r.W, r.H)/2 - 2.5
	if rad <= 0 {
		return
	}
	strokeArc(p, cx, cy, rad, 2.5, -math.Pi/2, 2*math.Pi, tone.Alpha(0.25))
	if share > 0 {
		length := max(0.01, share/100*2*math.Pi*rad-2.5)
		sweep := length / rad
		strokeArc(p, cx, cy, rad, 2.5, -math.Pi/2, sweep, tone)
	}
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
			pct := int(math.Round(contextPercent(sc.contextSig.Get())))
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
						s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.Grow(1),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string { return contextCapacity(sc.contextSig.Get()) }).Style(
						s.FontSize(kit.Type(app).Meta), s.Shrink(0),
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
							return s.Percent(float32(contextPercent(sc.contextSig.Get())))
						}),
						s.Background(func() s.Color {
							return contextTone(app, contextPercent(sc.contextSig.Get()))
						}),
					)
				})
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(280)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
						ui.For(func() []contextRow {
							m := sc.contextSig.Get()
							if m == nil {
								return nil
							}
							return m.Rows
						}, func(r contextRow) string { return r.Key }, func(r contextRow) {
							row := r
							ui.Row().Style(s.Width(s.Fill), s.Height(26), s.Gap(8), s.Align(s.Center)).Children(func() {
								ui.Text(func() string { return contextLabel(row) }).Style(
									s.FontSize(kit.Type(app).Meta), s.Grow(1), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
								ui.Text(func() string {
									m := sc.contextSig.Get()
									about := ""
									if m != nil && m.Estimated && row.Key != "free" {
										about = "~"
									}
									return about + tokensText(row.Tokens)
								}).Style(
									s.FontSize(kit.Type(app).Meta), s.Shrink(0),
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
									s.FontSize(kit.Type(app).Meta), s.Shrink(0), s.Width(48), s.TextAlign(s.End),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							})
						})
					})
				})
				ui.Show(func() bool {
					m := sc.contextSig.Get()
					return !contextDetailed(m)
				}, func() {
					ui.Text(func() string { return i18n.T("composer.contextProbing") }).Style(
						s.FontSize(kit.Type(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
				ui.Text(func() string {
					return contextNote(sc.contextSig.Get(), engineLabel(app, sc, h.TaskID()))
				}).Style(
					s.FontSize(kit.Type(app).Meta), s.LineHeight(1.4),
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
