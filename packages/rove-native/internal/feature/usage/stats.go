package usage

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/chart"

	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

type TokenSum struct {
	Input          float64
	Output         float64
	CacheRead      float64
	CacheWrite     float64
	Tokens         float64
	Cost           float64
	UnpricedTokens float64
}

type EngineSum struct {
	Engine string
	Sum    TokenSum
}

type DayStats struct {
	Day     string
	Sum     TokenSum
	Engines []EngineSum
}

type StatsSummary struct {
	Total      TokenSum
	Engines    []EngineSum
	Days       []DayStats
	ActiveDays int
	Busiest    *DayStats
}

func addLedgerRow(sum TokenSum, row LedgerRow) TokenSum {
	sum.Input += row.Input
	sum.Output += row.Output
	sum.CacheRead += row.CacheRead
	sum.CacheWrite += row.CacheWrite
	sum.Tokens += row.Input + row.Output + row.CacheRead + row.CacheWrite
	sum.Cost += row.Cost
	sum.UnpricedTokens += row.UnpricedTokens
	return sum
}

func cacheShare(sum TokenSum) *float64 {
	prompt := sum.Input + sum.CacheRead + sum.CacheWrite
	if prompt <= 0 {
		return nil
	}
	v := (sum.CacheRead + sum.CacheWrite) / prompt
	return &v
}

func daysBetween(since, through string) []string {
	var y, m, d int
	if _, err := fmt.Sscanf(since, "%d-%d-%d", &y, &m, &d); err != nil || y == 0 {
		return nil
	}
	at := time.Date(y, time.Month(m), d, 12, 0, 0, 0, time.Local)
	out := []string{}
	for key := since; key <= through && len(out) < 400; {
		out = append(out, key)
		at = at.AddDate(0, 0, 1)
		key = at.Format("2006-01-02")
		if key == since {
			break
		}
	}
	return out
}

func summarize(rows []LedgerRow, since, through string) StatsSummary {
	byDay := map[string][]LedgerRow{}
	for _, row := range rows {
		byDay[row.Day] = append(byDay[row.Day], row)
	}
	days := make([]DayStats, 0, len(daysBetween(since, through)))
	for _, day := range daysBetween(since, through) {
		list := byDay[day]
		var total TokenSum
		byEngine := map[string]TokenSum{}
		for _, row := range list {
			total = addLedgerRow(total, row)
			byEngine[row.Engine] = addLedgerRow(byEngine[row.Engine], row)
		}
		engines := rankedSums(byEngine)
		days = append(days, DayStats{Day: day, Sum: total, Engines: engines})
	}
	byEngine := map[string]TokenSum{}
	var total TokenSum
	for _, row := range rows {
		total = addLedgerRow(total, row)
		byEngine[row.Engine] = addLedgerRow(byEngine[row.Engine], row)
	}
	summary := StatsSummary{Total: total, Engines: rankedSums(byEngine), Days: days}
	var busiest *DayStats
	for i := range days {
		d := &days[i]
		if d.Sum.Tokens > 0 {
			summary.ActiveDays++
			if busiest == nil || d.Sum.Tokens > busiest.Sum.Tokens {
				busiest = d
			}
		}
	}
	summary.Busiest = busiest
	return summary
}

func rankedSums(m map[string]TokenSum) []EngineSum {
	out := make([]EngineSum, 0, len(m))
	for eng, sum := range m {
		out = append(out, EngineSum{Engine: eng, Sum: sum})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Sum.Tokens != out[j].Sum.Tokens {
			return out[i].Sum.Tokens > out[j].Sum.Tokens
		}
		return out[i].Engine < out[j].Engine
	})
	return out
}

func heatLevel(tokens, peak float64) int {
	if tokens <= 0 || peak <= 0 {
		return 0
	}
	v := int(math.Ceil((tokens / peak) * 4))
	if v < 1 {
		return 1
	}
	if v > 4 {
		return 4
	}
	return v
}

func formatDuration(ms float64) string {
	if ms < 1000 {
		return fmt.Sprintf("%dms", int(math.Round(math.Max(0, ms))))
	}
	seconds := int(math.Round(ms / 1000))
	if seconds < 60 {
		return fmt.Sprintf("%ds", seconds)
	}
	minutes := seconds / 60
	if minutes < 60 {
		return fmt.Sprintf("%dm", minutes)
	}
	hours := minutes / 60
	if minutes%60 == 0 {
		return fmt.Sprintf("%dh", hours)
	}
	return fmt.Sprintf("%dh %dm", hours, minutes%60)
}

const dayMS = 86400000.0

func spanText(ms float64) string {
	if ms < dayMS {
		return formatDuration(ms)
	}
	d := int(math.Floor(ms / dayMS))
	h := int(math.Floor(math.Mod(ms, dayMS) / 3600000))
	return fill("usage.stats.dayHour", "d", strconv.Itoa(d), "h", strconv.Itoa(h))
}

func enginePartText(part string, sum TokenSum) string {
	label := i18nP(part)
	v := 0.0
	switch part {
	case "usage.stats.newInput":
		v = sum.Input
	case "usage.stats.output":
		v = sum.Output
	case "usage.stats.cacheRead":
		v = sum.CacheRead
	case "usage.stats.cacheWrite":
		v = sum.CacheWrite
	}
	return label + " " + compactTokens(v)
}

func mixParts(sum TokenSum) []string {
	return []string{
		enginePartText("usage.stats.newInput", sum),
		enginePartText("usage.stats.output", sum),
		enginePartText("usage.stats.cacheRead", sum),
		enginePartText("usage.stats.cacheWrite", sum),
	}
}

func moneyText(sum TokenSum) string {
	unpriced := ""
	if sum.UnpricedTokens > 0 {
		unpriced = fill("usage.stats.unpriced", "tokens", compactTokens(sum.UnpricedTokens))
	}
	if sum.Cost <= 0 {
		if unpriced != "" {
			return unpriced
		}
		return i18nP("usage.stats.noPrice")
	}
	if unpriced != "" {
		return usdText(sum.Cost) + " · " + unpriced
	}
	return usdText(sum.Cost)
}

func totalTokensOf(s SessionUse) Use { return s.Total }

func statsSection(app *state.App, m *Model) {
	if m.StatsRefused.Get() {
		note(app, i18nP("usage.stats.localOnly"))
		return
	}
	loaded := m.StatsLoaded.Get()
	errText := m.StatsErr.Get()
	stale := m.StatsStale.Get()
	data := m.Stats.Get()
	if !loaded {
		pendingRows(app, 12, 24)
		return
	}
	if data == nil {
		if errText != "" {
			sectionError(app, m, errText, "usage-retry-stats", m.loadStats)
			return
		}
		pendingRows(app, 12, 24)
		return
	}
	if stale && errText != "" {
		sectionError(app, m, errText, "usage-retry-stats", m.loadStats)
	}
	rove := data.Rove
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		sectionHeading(app, i18nP("usage.stats.rove"))
		if rove != nil {
			figures(app, []figureSpec{
				{Value: formatCount(rove.Sessions), Label: i18nP("usage.stats.sessions")},
				{Value: spanText(rove.TurnMs), Label: i18nP("usage.stats.agentTime")},
				{Value: formatCount(rove.LinkedPrs), Label: i18nP("usage.stats.linkedPrs")},
			})
			if rove.Since != nil {
				day := time.UnixMilli(int64(*rove.Since)).In(time.Local).Format("2006/1/2")
				note(app, fill("usage.stats.since", "day", day))
			}
		} else if data.Error != nil && *data.Error != "" {
			sectionError(app, m, *data.Error, "usage-retry-stats", m.loadStats)
		} else {
			pendingRows(app, 2, 24)
		}
		ruleLine(app)
		status := ""
		if data.Scanning != nil {
			status = fillT("usage.stats.scanning", "done", strconv.Itoa(data.Scanning.Done), "total", strconv.Itoa(data.Scanning.Total))
		} else if data.Tokens != nil {
			status = fillT("usage.stats.updated", "time", time.UnixMilli(int64(data.Tokens.ScannedAt)).In(time.Local).Format("15:04"))
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
			sectionHeading(app, fill("usage.stats.tokens", "days", strconv.Itoa(data.WindowDays)))
			ui.Box().Style(s.Grow(1))
			ui.Text(func() string { return status }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		if data.Tokens == nil {
			if data.Error != nil && *data.Error != "" {
				sectionError(app, m, *data.Error, "usage-retry-stats", m.loadStats)
			} else {
				pendingRows(app, 8, 24)
			}
		} else {
			statsTokens(app, m, data)
		}
		if data.Error != nil && *data.Error != "" && data.Tokens != nil {
			ui.Text(func() string { return fillT("usage.stats.failed", "error", *data.Error) }).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}
		ruleLine(app)
		ui.Column().Style(s.Width(s.Fill), s.Gap(3)).Children(func() {
			ui.Text(func() string { return i18nT("usage.stats.scopeTokens") }).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return fill("usage.stats.scopeCost", "date", data.Prices.AsOf) }).Style(
					s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				for _, src := range data.Prices.Sources {
					source := src
					if source.URL == "" {
						ui.Text(func() string { return source.Name }).Style(
							s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						continue
					}
					ui.Box().Style(
						s.Padding(0, 2), s.Cursor(s.CursorPointer),
					).OnClick(func() {
						if c := ui.Current(); c != nil {
							c.OpenURL(source.URL)
						}
					}).Key("usage-price:" + source.Name).Role(ui.RoleButton).
						Label(func() string { return source.Name }).Children(func() {
						ui.Text(func() string { return source.Name }).Style(
							s.FontSize(typeScale(app).Meta), s.Underline(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
						)
					})
				}
			})
			limit := formatCount(float64(data.TurnLimit))
			ui.Text(func() string { return fillT("usage.stats.scopeRove", "limit", limit) }).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}

func formatCount(v float64) string {
	n := int64(math.Round(v))
	s := strconv.FormatInt(n, 10)
	if len(s) <= 3 {
		return s
	}
	var out []byte
	start := len(s) % 3
	if start > 0 {
		out = append(out, s[:start]...)
		if start < len(s) {
			out = append(out, ',')
		}
	}
	for i := start; i < len(s); i += 3 {
		out = append(out, s[i:i+3]...)
		if i+3 < len(s) {
			out = append(out, ',')
		}
	}
	return string(out)
}

func statsTokens(app *state.App, m *Model, data *StatsReply) {
	snap := data.Tokens
	stats := summarize(snap.Rows, snap.Since, snap.Through)
	if stats.Total.Tokens == 0 {
		note(app, i18nP("usage.stats.empty"))
		return
	}
	share := cacheShare(stats.Total)
	shareText := "—"
	if share != nil {
		shareText = percentText(*share)
	}
	costText := "—"
	if stats.Total.Cost > 0 {
		costText = usdText(stats.Total.Cost)
	}
	figures(app, []figureSpec{
		{Value: compactTokens(stats.Total.Tokens), Label: i18nP("usage.stats.total")},
		{Value: costText, Label: i18nP("usage.stats.cost")},
		{Value: strconv.Itoa(stats.ActiveDays), Label: i18nP("usage.stats.activeDays")},
		{Value: shareText, Label: i18nP("usage.stats.cacheShare")},
	})
	if stats.Total.UnpricedTokens > 0 {
		note(app, fill("usage.stats.unpriced", "tokens", compactTokens(stats.Total.UnpricedTokens)))
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(24), s.Wrap(true), s.Align(s.Start)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(260), s.Gap(8)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				sectionHeading(app, i18nP("usage.stats.intensity"))
				if stats.Busiest != nil {
					ui.Text(func() string {
						return fillT("usage.stats.busiest", "day", shortDay(stats.Busiest.Day))
					}).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}
			})
			heatGrid(app, stats.Days)
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(260), s.Gap(8)).Children(func() {
			sectionHeading(app, i18nP("usage.stats.mix"))
			mixChart(app, stats.Total)
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Wrap(true), s.Align(s.Center)).Children(func() {
				labels := []string{"usage.stats.newInput", "usage.stats.output", "usage.stats.cacheRead", "usage.stats.cacheWrite"}
				values := []float64{stats.Total.Input, stats.Total.Output, stats.Total.CacheRead, stats.Total.CacheWrite}
				for i, key := range labels {
					if values[i] <= 0 {
						continue
					}
					tail := "0%"
					if stats.Total.Tokens > 0 {
						tail = percentText(values[i] / stats.Total.Tokens)
					}
					ui.Row().Style(s.Gap(5), s.Align(s.Center)).Children(func() {
						ui.Box().Style(s.Width(8), s.Height(8), s.Radius(3), s.Background(engineTone(app, i)))
						ui.Text(fmt.Sprintf("%s %s · %s", i18nT(key), compactTokens(values[i]), tail)).Style(
							s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				}
			})
		})
	})
	ruleLine(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(24), s.Wrap(true), s.Align(s.Start)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(260), s.Gap(2)).Children(func() {
			sectionHeading(app, i18nP("usage.stats.byEngine"))
			for _, row := range stats.Engines {
				engineSummary(app, m.EngineName(row.Engine), row.Sum)
			}
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(260), s.Gap(2)).Children(func() {
			sectionHeading(app, i18nP("usage.stats.byDay"))
			days := append([]DayStats(nil), stats.Days...)
			sort.SliceStable(days, func(i, j int) bool { return days[i].Day > days[j].Day })
			for _, day := range days {
				if day.Sum.Tokens <= 0 {
					continue
				}
				statsDay(app, m, day)
			}
		})
	})
}

func shortDay(day string) string {
	if len(day) > 5 {
		return day[5:]
	}
	return day
}

func engineSummary(app *state.App, name string, sum TokenSum) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(1), s.Padding(5, 0)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(name).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			ui.Text(compactTokens(sum.Tokens)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
		ui.Text(strings.Join(mixParts(sum), " · ")).Style(
			s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Text(func() string { return moneyText(sum) }).Style(
			s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func statsDay(app *state.App, m *Model, day DayStats) {
	open := m.Fold("stats:day:" + day.Day)
	ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Padding(4, 6), s.Radius(6),
			s.Cursor(s.CursorPointer),
		).OnClick(func() { m.ToggleFold("stats:day:" + day.Day) }).
			Key("usage-day:" + day.Day).Role(ui.RoleButton).Label(shortDay(day.Day)).Children(func() {
			chevron(app, open)
			ui.Text(shortDay(day.Day)).Style(
				s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(compactTokens(day.Sum.Tokens)).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			cost := "—"
			if day.Sum.Cost > 0 {
				cost = usdText(day.Sum.Cost)
			}
			ui.Text(cost).Style(
				s.FontSize(typeScale(app).Meta), s.Width(72), s.SingleLine(true), s.Align(s.End),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		if open {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(2, 0, 4, 20)).Children(func() {
				for _, eng := range day.Engines {
					engineSummary(app, m.EngineName(eng.Engine), eng.Sum)
				}
			})
		}
	})
}

func engineTone(app *state.App, i int) s.Color {
	pal := app.Palette.Get()
	tones := []s.Color{pal.Accent, pal.Info, pal.Merged, pal.Subtle}
	if i < 0 {
		i = 0
	}
	return tones[i%len(tones)]
}

func mixChart(app *state.App, sum TokenSum) {
	total := sum.Input + sum.Output + sum.CacheRead + sum.CacheWrite
	if total <= 0 {
		return
	}
	parts := []float64{sum.Input, sum.Output, sum.CacheRead, sum.CacheWrite}
	labels := []string{"usage.stats.newInput", "usage.stats.output", "usage.stats.cacheRead", "usage.stats.cacheWrite"}
	x := chart.NewLinear(0, total)
	chart.Plot(chart.Axes{Gap: 0}, func(area ui.Element) {
		off := 0.0
		for i, v := range parts {
			if v <= 0 {
				continue
			}
			start := off
			off += v
			color := engineTone(app, i)
			chart.Rect(x.Span(start, off), chart.Span{Lo: 0, Hi: 1}).
				Style(s.Background(color), s.Radius(func() float32 {
					if i == 0 {
						return 4
					}
					return 0
				}()), s.Cursor(s.CursorDefault)).
				Tooltip(fmt.Sprintf("%s: %s", fill(labels[i]), compactTokens(v)))
		}
	}).Style(s.Width(s.Fill), s.Height(14)).Label(i18nP("usage.stats.mix"))
}

func heatGrid(app *state.App, days []DayStats) {
	peak := 0.0
	for _, d := range days {
		if d.Sum.Tokens > peak {
			peak = d.Sum.Tokens
		}
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(3), s.Wrap(true)).Label(i18nP("usage.stats.intensity")).Children(func() {
		for _, d := range days {
			level := heatLevel(d.Sum.Tokens, peak)
			day := d
			ui.Box().Style(
				s.Width(12), s.Height(12), s.Radius(3),
				s.Background(func() s.Color {
					pal := app.Palette.Get()
					if level == 0 {
						return pal.Inset
					}
					a := []float32{0, 0.25, 0.5, 0.75, 1}[level]
					return pal.Accent.Alpha(a)
				}),
			).Tooltip(fmt.Sprintf("%s · %s", shortDay(day.Day), compactTokens(day.Sum.Tokens)))
		}
	})
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
		first, last := "", ""
		if len(days) > 0 {
			first = shortDay(days[0].Day)
			last = shortDay(days[len(days)-1].Day)
		}
		ui.Text(first).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		ui.Box().Style(s.Grow(1))
		ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return i18nT("usage.stats.less") }).Style(
				s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			for level := range 5 {
				lv := level
				ui.Box().Style(
					s.Width(10), s.Height(10), s.Radius(2),
					s.Background(func() s.Color {
						pal := app.Palette.Get()
						if lv == 0 {
							return pal.Inset
						}
						a := []float32{0, 0.25, 0.5, 0.75, 1}[lv]
						return pal.Accent.Alpha(a)
					}),
				)
			}
			ui.Text(func() string { return i18nT("usage.stats.more") }).Style(
				s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		ui.Box().Style(s.Grow(1))
		ui.Text(last).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	})
}
