package usage

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/kit"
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

const dayMS = 86400000.0

func spanText(ms float64) string {
	if ms < dayMS {
		return kit.Duration(ms)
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
	return label + " " + kit.Tokens(v)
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
		unpriced = fill("usage.stats.unpriced", "tokens", kit.Tokens(sum.UnpricedTokens))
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

func shortDay(day string) string {
	if len(day) > 5 {
		return day[5:]
	}
	return day
}

func usdText(n float64) string {
	neg := n < 0
	if neg {
		n = -n
	}
	var body string
	if n < 100 {
		body = fmt.Sprintf("%.2f", n)
	} else {
		body = fmt.Sprintf("%.0f", n)
	}
	intPart := body
	frac := ""
	if i := strings.IndexByte(body, '.'); i >= 0 {
		intPart, frac = body[:i], body[i:]
	}
	var out []byte
	start := len(intPart) % 3
	if start > 0 {
		out = append(out, intPart[:start]...)
		if start < len(intPart) {
			out = append(out, ',')
		}
	}
	for i := start; i < len(intPart); i += 3 {
		out = append(out, intPart[i:i+3]...)
		if i+3 < len(intPart) {
			out = append(out, ',')
		}
	}
	sign := ""
	if neg {
		sign = "-"
	}
	return sign + "$" + string(out) + frac
}

func sumUsd(usd, unpriced float64) string {
	if unpriced <= 0 {
		return usdText(usd)
	}
	if usd > 0 {
		return "≥" + usdText(usd)
	}
	return "—"
}

func percentText(n float64) string {
	if n > 0 && n < 0.01 {
		return "<1%"
	}
	if n < 1 && n >= 0.995 {
		return fmt.Sprintf("%.1f%%", math.Floor(n*1000)/10)
	}
	return fmt.Sprintf("%.0f%%", math.Round(n*100))
}
