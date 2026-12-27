package usage

import (
	"slices"
	"sort"
	"strings"
	"time"
)

func localDay(ms float64) string {
	return time.UnixMilli(int64(ms)).In(time.Local).Format("2006-01-02")
}

func dayKeys(now time.Time, count int) []string {
	keys := make([]string, 0, count)
	for i := count - 1; i >= 0; i-- {
		d := now.AddDate(0, 0, -i)
		keys = append(keys, d.In(time.Local).Format("2006-01-02"))
	}
	return keys
}

func tokensOf(t TurnRecord) float64 {
	if t.Usage == nil {
		return 0
	}
	return t.Usage.InputTokens + t.Usage.OutputTokens
}

func msOf(t TurnRecord) float64 {
	d := t.EndedAt - t.StartedAt
	if d < 0 {
		return 0
	}
	return d
}

func addTurn(sum *ReceiptSum, t TurnRecord) {
	sum.Turns++
	sum.Tokens += tokensOf(t)
	sum.Ms += msOf(t)
	if t.Usd == nil {
		sum.Unpriced++
	} else {
		sum.Usd += *t.Usd
	}
}

func buildReceipt(reply TurnsReply, now time.Time, count, limit int) ReceiptData {
	keys := dayKeys(now, count)
	index := make(map[string]int, len(keys))
	days := make([]ReceiptDay, len(keys))
	for i, k := range keys {
		index[k] = i
		days[i] = ReceiptDay{Day: k, ByEngine: map[string]float64{}}
	}
	oldest := 0.0
	haveOld := false
	for _, turn := range reply.Turns {
		if !haveOld || turn.StartedAt < oldest {
			oldest = turn.StartedAt
			haveOld = true
		}
		at, ok := index[localDay(turn.StartedAt)]
		if !ok {
			continue
		}
		d := &days[at]
		var sum ReceiptSum
		sum.Turns, sum.Tokens, sum.Ms, sum.Usd, sum.Unpriced = d.Turns, d.Tokens, d.Ms, d.Usd, d.Unpriced
		addTurn(&sum, turn)
		d.Turns, d.Tokens, d.Ms, d.Usd, d.Unpriced = sum.Turns, sum.Tokens, sum.Ms, sum.Usd, sum.Unpriced
		engine := turn.Vendor
		if engine == "" {
			engine = "unknown"
		}
		d.ByEngine[engine] += tokensOf(turn)
	}
	var cutoff *ReceiptCutoff
	if len(reply.Turns) >= limit && haveOld {
		day := localDay(oldest)
		cutoff = &ReceiptCutoff{Count: len(reply.Turns), Day: day}
		for i := range days {
			if days[i].Day <= day {
				days[i].Partial = true
			}
		}
	}
	shown := make(map[string]bool, len(keys))
	for _, k := range keys {
		shown[k] = true
	}
	type modelKey struct{ engine, model string }
	models := map[modelKey]*ReceiptModel{}
	for _, turn := range reply.Turns {
		if !shown[localDay(turn.StartedAt)] {
			continue
		}
		if turn.Model == "<synthetic>" && tokensOf(turn) == 0 {
			continue
		}
		engine := turn.Vendor
		if engine == "" {
			engine = "unknown"
		}
		model := normalizeModel(engine, turn.Model)
		var sum ReceiptSum
		addTurn(&sum, turn)
		k := modelKey{engine: engine, model: model}
		row := models[k]
		if row == nil {
			row = &ReceiptModel{Engine: engine, Model: model}
			models[k] = row
		}
		row.Turns += sum.Turns
		row.Tokens += sum.Tokens
		row.Ms += sum.Ms
		row.Usd += sum.Usd
		row.Unpriced += sum.Unpriced
	}
	list := make([]ReceiptModel, 0, len(models))
	for _, row := range models {
		list = append(list, *row)
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Tokens != list[j].Tokens {
			return list[i].Tokens > list[j].Tokens
		}
		return list[i].Turns > list[j].Turns
	})
	return ReceiptData{Days: days, Models: list, Cutoff: cutoff, Readers: reply.Readers}
}

func normalizeModel(engine, model string) string {
	trimmed := strings.TrimSpace(model)
	if trimmed == "" || trimmed == "<synthetic>" {
		return "unknown"
	}
	lower := strings.ToLower(trimmed)
	prefix := strings.ToLower(engine) + "/"
	if engine != "unknown" && strings.HasPrefix(lower, prefix) {
		if rest := strings.TrimSpace(trimmed[len(prefix):]); rest != "" {
			trimmed = rest
		}
	}
	return withoutPath(trimmed)
}

func withoutPath(model string) string {
	if model == "" {
		return model
	}
	first := model[0]
	if first != '~' && !strings.ContainsAny(model, `/\:`) {
		return model
	}
	parts := strings.FieldsFunc(model, func(r rune) bool { return r == '/' || r == '\\' })
	if len(parts) == 0 {
		return model
	}
	return parts[len(parts)-1]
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
