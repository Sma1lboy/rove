package usage

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

var mixKeys = [...]string{"usage.stats.newInput", "usage.stats.output", "usage.stats.cacheRead", "usage.stats.cacheWrite"}

func statsSection(app *state.App, m *Model) {
	refused := m.StatsRefused.Get()
	errText := m.StatsErr.Get()
	stale := m.StatsStale.Get()
	data := m.Stats.Get()
	if refused {
		paragraph(app, i18nP("usage.stats.localOnly"), mutedC)
		return
	}
	if data == nil {
		if errText != "" {
			sectionError(app, errText, "usage-retry-stats", m.loadStats)
			return
		}
		pendingRows(app, 12)
		return
	}
	failed := ""
	if data.Error != nil {
		failed = *data.Error
	}
	// pending stands in for a part the reply does not have yet.
	pending := func(rows int) {
		if failed != "" {
			sectionError(app, failed, "usage-retry-stats", m.loadStats)
			return
		}
		pendingRows(app, rows)
	}
	staleBlock(m, stale, func() {
		if errText != "" {
			sectionError(app, errText, "usage-retry-stats", m.loadStats)
		}
		headRow(app, i18nP("usage.stats.rove"), nil)
		if rove := data.Rove; rove != nil {
			figures(app, []figureSpec{
				{Value: strconv.FormatFloat(rove.Sessions, 'f', -1, 64), Label: i18nP("usage.stats.sessions")},
				{Value: spanText(rove.TurnMs), Label: i18nP("usage.stats.agentTime")},
				{Value: strconv.FormatFloat(rove.LinkedPrs, 'f', -1, 64), Label: i18nP("usage.stats.linkedPrs")},
			})
			if rove.Since != nil {
				day := time.UnixMilli(int64(*rove.Since)).In(time.Local).Format("2006/1/2")
				note(app, fill("usage.stats.since", "day", day))
			}
		} else {
			pending(2)
		}
		ruleLine(app)
		status := ""
		if data.Scanning != nil {
			status = fill("usage.stats.scanning", "done", strconv.Itoa(data.Scanning.Done), "total", strconv.Itoa(data.Scanning.Total))
		} else if data.Tokens != nil {
			status = fill("usage.stats.updated", "time", time.UnixMilli(int64(data.Tokens.ScannedAt)).In(time.Local).Format("15:04"))
		}
		headRow(app, fill("usage.stats.tokens", "days", strconv.Itoa(data.WindowDays)), func() { text(app, status, mutedC) })
		if data.Tokens == nil {
			pending(8)
		} else {
			statsTokens(app, m, data.Tokens)
			if failed != "" {
				paragraph(app, fill("usage.stats.failed", "error", failed), errorC).Style(s.Margin(8, 0, 0, 0))
			}
		}
		ruleLine(app)
		statsFoot(app, data)
	})
}

func statsFoot(app *state.App, data *StatsReply) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
		paragraph(app, i18nP("usage.stats.scopeTokens"), subtleC)
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Align(s.Center)).Children(func() {
			paragraph(app, fill("usage.stats.scopeCost", "date", data.Prices.AsOf)+" ", subtleC)
			for i, source := range data.Prices.Sources {
				if i > 0 {
					text(app, " · ", subtleC)
				}
				if source.URL == "" {
					text(app, source.Name, subtleC)
					continue
				}
				ui.ButtonBase().Key("usage-price:" + source.Name).Label(source.Name).Style(s.Cursor(s.CursorPointer)).
					OnClick(func() {
						if c := ui.Current(); c != nil {
							c.OpenURL(source.URL)
						}
					}).Children(func() {
					text(app, source.Name, subtleC).Style(s.Underline(true))
				})
			}
		})
		paragraph(app, fill("usage.stats.scopeRove", "limit", formatCount(float64(data.TurnLimit))), subtleC)
	})
}

func statsTokens(app *state.App, m *Model, snap *LedgerSnapshot) {
	stats := summarize(snap.Rows, snap.Since, snap.Through)
	if stats.Total.Tokens == 0 {
		paragraph(app, i18nP("usage.stats.empty"), mutedC)
		return
	}
	shareText := "—"
	if share := cacheShare(stats.Total); share != nil {
		shareText = percentText(*share)
	}
	costText := "—"
	if stats.Total.Cost > 0 {
		costText = usdText(stats.Total.Cost)
	}
	figures(app, []figureSpec{
		{Value: kit.Tokens(stats.Total.Tokens), Label: i18nP("usage.stats.total")},
		{Value: costText, Label: i18nP("usage.stats.cost")},
		{Value: strconv.Itoa(stats.ActiveDays), Label: i18nP("usage.stats.activeDays")},
		{Value: shareText, Label: i18nP("usage.stats.cacheShare")},
	})
	if stats.Total.UnpricedTokens > 0 {
		note(app, fill("usage.stats.unpriced", "tokens", kit.Tokens(stats.Total.UnpricedTokens)))
	}
	ui.Column().Style(s.Width(s.Fill), s.Margin(20, 0, 0, 0)).Children(func() {
		columns(app, 34, 6, 20, func() {
			ui.Column().Children(func() {
				headRow(app, i18nP("usage.stats.intensity"), func() {
					if stats.Busiest != nil {
						text(app, fill("usage.stats.busiest", "day", shortDay(stats.Busiest.Day)), mutedC)
					}
				})
				heatGrid(app, stats.Days)
			})
			ui.Column().Children(func() {
				headRow(app, i18nP("usage.stats.mix"), nil)
				mixChart(app, stats.Total)
			})
		})
	})
	ruleLine(app)
	columns(app, 34, 6, 20, func() {
		ui.Column().Children(func() {
			headRow(app, i18nP("usage.stats.byEngine"), nil)
			for _, row := range stats.Engines {
				engineSummary(app, m.EngineName(row.Engine), row.Sum)
			}
		})
		ui.Column().Children(func() {
			headRow(app, i18nP("usage.stats.byDay"), nil)
			for _, day := range slices.Backward(stats.Days) {
				if day.Sum.Tokens > 0 {
					statsDay(app, m, day)
				}
			}
		})
	})
}

func engineSummary(app *state.App, name string, sum TokenSum) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(2, 0)).Children(func() {
		leader(app, func() {
			text(app, name, inkC).Style(s.MinWidth(0), s.Shrink(1))
		}, func() {
			text(app, kit.Tokens(sum.Tokens), inkC)
		})
		paragraph(app, strings.Join(mixParts(sum), " · "), subtleC).Style(s.PaddingLeft(2 * ch(app)))
		paragraph(app, moneyText(sum), subtleC).Style(s.PaddingLeft(2 * ch(app)))
	})
}

func statsDay(app *state.App, m *Model, day DayStats) {
	foldKey := "stats:day:" + day.Day
	open := m.Fold(foldKey)
	cost := "—"
	if day.Sum.Cost > 0 {
		cost = usdText(day.Sum.Cost)
	}
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		pressable(app, "usage-day:"+day.Day, shortDay(day.Day), func() { m.ToggleFold(foldKey) }, func() {
			ui.Row().Style(s.Gap(ch(app)), s.Align(s.Center)).Children(func() {
				chevron(app, open)
				ui.Row().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
					leader(app, func() { text(app, shortDay(day.Day), inkC) }, func() { text(app, kit.Tokens(day.Sum.Tokens), inkC) })
				})
				text(app, cost, subtleC).Style(s.Width(9*ch(app)), s.TextAlign(s.End))
			})
		})
		if open {
			ui.Column().Style(s.Gap(4), s.Padding(2, 0, 8, 10+ch(app))).Children(func() {
				for _, eng := range day.Engines {
					engineSummary(app, m.EngineName(eng.Engine), eng.Sum)
				}
			})
		}
	})
}

func mixChart(app *state.App, sum TokenSum) {
	values := [...]float64{sum.Input, sum.Output, sum.CacheRead, sum.CacheWrite}
	parts := make([]barPart, len(values))
	for i, v := range values {
		parts[i] = barPart{tone: i, size: v}
	}
	stackBar(app, 100, parts)
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(2*ch(app)), s.GapY(4), s.Margin(8, 0, 0, 0)).Children(func() {
		for i, key := range mixKeys {
			share := "0%"
			if sum.Tokens > 0 {
				share = percentText(values[i] / sum.Tokens)
			}
			legendItem(app, i, fmt.Sprintf("%s %s · %s", i18nP(key), kit.Tokens(values[i]), share))
		}
	})
}

var heatAlpha = [...]float32{0, 0.25, 0.5, 0.75, 1}

func heatColor(app *state.App, level int) func() s.Color {
	return func() s.Color {
		pal := app.Palette.Get()
		if level == 0 {
			return pal.Inset
		}
		return pal.Accent.Alpha(heatAlpha[level])
	}
}

func heatGrid(app *state.App, days []DayStats) {
	peak := 0.0
	for _, d := range days {
		peak = max(peak, d.Sum.Tokens)
	}
	ui.Box().Style(s.Width(s.Fill), s.Columns(s.Repeat(21, s.Fr(1))), s.Gap(4)).
		Label(func() string { return i18nT("usage.stats.intensity") }).Children(func() {
		for _, day := range days {
			ui.Box().Style(
				s.AspectRatio(1), s.Radius(2), s.Background(heatColor(app, heatLevel(day.Sum.Tokens, peak))),
			).Tooltip(fmt.Sprintf("%s · %s", shortDay(day.Day), kit.Tokens(day.Sum.Tokens)))
		}
	})
	first, last := "", ""
	if len(days) > 0 {
		first, last = shortDay(days[0].Day), shortDay(days[len(days)-1].Day)
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center), s.Margin(8, 0, 0, 0)).Children(func() {
		text(app, first, subtleC)
		ui.Box().Style(s.Grow(1))
		text(app, i18nP("usage.stats.less"), subtleC)
		for level := range heatAlpha {
			ui.Box().Style(s.Width(10), s.Height(10), s.Radius(2), s.Background(heatColor(app, level)))
		}
		text(app, i18nP("usage.stats.more"), subtleC)
		ui.Box().Style(s.Grow(1))
		text(app, last, subtleC)
	})
}
