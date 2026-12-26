package usage

import (
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/chart"

	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

func receiptSection(app *state.App, m *Model) {
	loaded := m.ReceiptLoaded.Get()
	errText := m.ReceiptErr.Get()
	stale := m.ReceiptStale.Get()
	data := m.Receipt.Get()
	if !loaded {
		pendingRows(app, 12, 24)
		return
	}
	if errText != "" {
		sectionError(app, m, errText, "usage-retry-turns", m.loadReceipt)
		if !stale {
			ruleLine(app)
			sessionsSection(app, m)
			ruleLine(app)
			outcomesSection(app, m)
			quotaWithRule(app, m)
			return
		}
	}
	summary := receiptSummary(data)
	ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			ui.Text("rove").Style(
				s.Font(theme.MonoFont), s.FontSize(typeScale(app).Display), s.FontWeight(s.Bold),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18nT("usage.receipt") }).Style(
					s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				if len(data.Days) > 0 {
					span := shortDay(data.Days[0].Day) + " → " + shortDay(data.Days[len(data.Days)-1].Day)
					ui.Text(span).Style(
						s.FontSize(typeScale(app).Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
			ui.Box().Style(s.Grow(1))
			if summary.Total.Turns > 0 {
				barcode(app, summary.Total)
			}
		})
		ruleLine(app)
		if summary.Total.Turns == 0 {
			note(app, i18nP("usage.empty"))
			ruleLine(app)
			sessionsSection(app, m)
			ruleLine(app)
			outcomesSection(app, m)
			quotaWithRule(app, m)
		} else {
			ui.Row().Style(s.Width(s.Fill), s.Gap(24), s.Wrap(true), s.Align(s.Start)).Children(func() {
				ui.Column().Style(s.Width(220), s.Gap(4)).Children(func() {
					sectionHeading(app, i18nP("usage.total"))
					ui.Text(compactTokens(summary.Total.Tokens)).Style(
						s.FontSize(func() float32 { return typeScale(app).Display() * 2 }), s.FontWeight(s.Bold), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					turnKey := "usage.turns"
					if summary.Total.Turns == 1 {
						turnKey = "usage.turnsOne"
					}
					meta := fill(turnKey, "count", strconv.Itoa(summary.Total.Turns)) + " · " +
						formatDuration(summary.Total.Ms) + " · " + sumUsd(summary.Total.Usd, float64(summary.Total.Unpriced))
					ui.Text(meta).Style(
						s.FontSize(typeScale(app).Meta), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(380), s.Gap(6)).Children(func() {
					perDayChart(app, m, data, summary)
				})
			})
			note(app, fill("usage.turnScope", "days", strconv.Itoa(receiptDays), "count", strconv.Itoa(receiptTurns)))
			ruleLine(app)
			sessionsSection(app, m)
			ruleLine(app)
			byModelSection(app, m, data, summary)
			ruleLine(app)
			outcomesSection(app, m)
			quotaWithRule(app, m)
		}
		ruleLine(app)
		receiptFoot(app, m, data, summary)
	})
}

type receiptTotals struct {
	Total  ReceiptSum
	Shown  []string
	Peak   float64
	Days   []ReceiptDay
	Totals map[string]float64
}

func receiptSummary(data ReceiptData) receiptTotals {
	totals := map[string]float64{}
	for _, day := range data.Days {
		for engine, tok := range day.ByEngine {
			totals[engine] += tok
		}
	}
	shown := make([]string, 0, len(totals))
	for engine := range totals {
		shown = append(shown, engine)
	}
	slices.Sort(shown)
	sort.SliceStable(shown, func(i, j int) bool { return totals[shown[i]] > totals[shown[j]] })
	peak := 0.0
	for _, day := range data.Days {
		if day.Tokens > peak {
			peak = day.Tokens
		}
	}
	days := data.Days
	if len(days) > 0 {
		first := 0
		for i, day := range days {
			if day.Turns > 0 {
				first = i
				break
			}
		}
		days = days[first:]
	}
	var total ReceiptSum
	for _, day := range data.Days {
		total.Turns += day.Turns
		total.Tokens += day.Tokens
		total.Ms += day.Ms
		total.Usd += day.Usd
		total.Unpriced += day.Unpriced
	}
	return receiptTotals{Total: total, Shown: shown, Peak: peak, Days: days, Totals: totals}
}

func barcode(app *state.App, total ReceiptSum) {
	digits := fmt.Sprintf("%.0f%.0f%.0f", total.Tokens, float64(total.Turns), total.Ms)
	repeated := strings.Repeat(digits, 8)
	runes := []rune(repeated)
	if len(runes) > 36 {
		runes = runes[:36]
	}
	ui.Box().Style(s.Width(180), s.Height(26), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Peek()
		x := r.X
		for _, ch := range runes {
			d := int(ch - '0')
			if d < 0 || d > 9 {
				d = 0
			}
			w := 1 + float32(d%3)
			gap := 1 + float32(d%2)
			if x+w > r.X+r.W {
				break
			}
			p.Fill(ui.Rect{X: x, Y: r.Y, W: w, H: r.H}, pal.Ink.Alpha(0.72), 0)
			x += w + gap
		}
	})
}

func perDayChart(app *state.App, m *Model, data ReceiptData, summary receiptTotals) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
		sectionHeading(app, i18nP("usage.perDay"))
		if len(summary.Shown) > 1 {
			ui.Row().Style(s.Gap(10), s.Wrap(true), s.Align(s.Center)).Children(func() {
				for i, engine := range summary.Shown {
					ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
						ui.Box().Style(s.Width(8), s.Height(8), s.Radius(3), s.Background(engineTone(app, i)))
						ui.Text(func() string { return m.EngineName(engine) }).Style(
							s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				}
			})
		}
	})
	days := summary.Days
	if len(days) == 0 || summary.Peak <= 0 {
		pendingRows(app, 3, 18)
		return
	}
	n := len(days)
	x := chart.NewLinear(0, summary.Peak)
	var left, right []chart.Tick
	for i, day := range days {
		center := float32(1 - (float64(i)+0.5)/float64(n))
		label := shortDay(day.Day)
		if day.Partial {
			label += "~"
		}
		left = append(left, chart.Tick{At: center, Value: float64(i), Label: label})
		rightText := ""
		if day.Turns > 0 {
			rightText = compactTokens(day.Tokens) + " · " + strconv.Itoa(day.Turns) + "t · " + formatDuration(day.Ms)
		}
		right = append(right, chart.Tick{At: center, Value: float64(i), Label: rightText})
	}
	axes := chart.Axes{
		Left: left, Right: right, Gap: 8,
		Label: func(side chart.Side, tick chart.Tick) {
			ui.Text(func() string { return tick.Label }).Style(
				s.NoWrap(true), s.FontSize(typeScale(app).Meta),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if side == chart.Right {
						return p.Subtle
					}
					return p.Muted
				}),
			)
		},
	}
	chart.Plot(axes, func(area ui.Element) {
		for i, day := range days {
			center := float32(1 - (float64(i)+0.5)/float64(n))
			half := float32(0.34 / float64(n))
			cum := 0.0
			for idx, engine := range summary.Shown {
				v := day.ByEngine[engine]
				if v <= 0 {
					continue
				}
				start := cum
				cum += v
				name := m.EngineName(engine)
				val := v
				chart.Rect(x.Span(start, cum), chart.Span{Lo: center - half, Hi: center + half}).
					Style(s.Background(engineTone(app, idx)), s.Radius(2), s.Cursor(s.CursorDefault)).
					Tooltip(fmt.Sprintf("%s · %s · %s", shortDay(day.Day), name, compactTokens(val)))
			}
		}
	}).Style(s.Width(s.Fill), s.Height(float32(n)*25+4)).Label(i18nP("usage.perDay"))
}

func byModelSection(app *state.App, m *Model, data ReceiptData, summary receiptTotals) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
			sectionHeading(app, fill("usage.byModel", "days", strconv.Itoa(receiptDays)))
			ui.Box().Style(s.Grow(1))
			ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18nT("usage.tokensHead") }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				ui.Text(func() string { return i18nT("usage.usdHead") }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(24), s.Wrap(true), s.Align(s.Start)).Children(func() {
			for _, row := range data.Models {
				item := row
				ui.Column().Style(s.Grow(1), s.MinWidth(260), s.Gap(1), s.Padding(4, 0)).Children(func() {
					ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
						ui.Text(func() string { return item.Model }).Style(
							s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(compactTokens(item.Tokens)).Style(
							s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						ui.Text(func() string { return sumUsd(item.Usd, float64(item.Unpriced)) }).Style(
							s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
						)
					})
					sub := []string{}
					if item.Engine != "" {
						sub = append(sub, m.EngineName(item.Engine))
					}
					sub = append(sub, strconv.Itoa(item.Turns)+"t", formatDuration(item.Ms))
					ui.Text(strings.Join(sub, " · ")).Style(
						s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			}
		})
	})
}

func outcomesSection(app *state.App, m *Model) {
	loaded := m.OutcomesLoaded.Get()
	errText := m.OutcomesErr.Get()
	stale := m.OutcomesStale.Get()
	out := m.Outcomes.Get()
	loadedTitle := false
	title := func() {
		if !loadedTitle {
			loadedTitle = true
			sectionHeading(app, i18nP("usage.outcomes.title"))
		}
	}
	if !loaded {
		title()
		pendingRows(app, 2, 24)
		return
	}
	if out == nil {
		if errText != "" {
			title()
			sectionError(app, m, errText, "usage-retry-outcomes", m.loadOutcomes)
		} else {
			title()
			pendingRows(app, 2, 24)
		}
		return
	}
	title()
	if errText != "" && stale {
		sectionError(app, m, errText, "usage-retry-outcomes", m.loadOutcomes)
	}
	if out.Merged+out.Closed+out.Abandoned == 0 {
		note(app, i18nP("usage.outcomes.empty"))
		return
	}
	usdValue := "—"
	if out.CostPerMerged.Usd != nil {
		usdValue = usdText(*out.CostPerMerged.Usd)
	}
	tauValue := "—"
	if out.CostPerMerged.Tau != nil {
		tauValue = compactTokens(*out.CostPerMerged.Tau)
	}
	figures(app, []figureSpec{
		{Value: usdValue, Label: i18nP("usage.outcomes.usd")},
		{Value: tauValue, Label: i18nP("usage.outcomes.tau")},
		{Value: strconv.Itoa(out.Merged), Label: i18nP("usage.outcomes.merged")},
		{Value: strconv.Itoa(out.Closed), Label: i18nP("usage.outcomes.closed")},
		{Value: strconv.Itoa(out.Abandoned), Label: i18nP("usage.outcomes.abandoned")},
	})
	scope := i18nP("usage.outcomes.scope")
	if out.Unpriced > 0 {
		scope += " " + fill("usage.outcomes.unpriced", "count", strconv.Itoa(out.Unpriced))
	}
	note(app, scope)
}

func quotaWithRule(app *state.App, m *Model) {
	ui.Dynamic(func() {
		if len(m.Quota.Get()) == 0 && m.QuotaErr.Get() == "" {
			return
		}
		ruleLine(app)
		quotaSection(app, m)
	})
}

func receiptFoot(app *state.App, m *Model, data ReceiptData, summary receiptTotals) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		if data.Cutoff != nil {
			note(app, fill("usage.cutoff", "count", strconv.Itoa(data.Cutoff.Count), "day", shortDay(data.Cutoff.Day)))
		}
		known := map[string]bool{}
		for _, r := range data.Readers {
			known[r] = true
		}
		seen := map[string]bool{}
		var uncounted []string
		for _, t := range m.app.Tasks.Get() {
			if t.Engine == nil || t.Engine.ID == "" {
				continue
			}
			id := t.Engine.ID
			if !known[id] && !seen[id] {
				seen[id] = true
				uncounted = append(uncounted, id)
			}
		}
		if len(uncounted) > 0 {
			names := make([]string, 0, len(uncounted))
			for _, id := range uncounted {
				names = append(names, m.EngineName(id))
			}
			note(app, fill("usage.noReader", "engines", strings.Join(names, ", ")))
		}
		ui.Row().Style(s.Width(s.Fill)).Children(func() {
			ui.Box().Style(s.Grow(1))
			ui.Text(func() string { return strings.ToUpper(i18nT("usage.thanks")) }).Style(
				s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}
