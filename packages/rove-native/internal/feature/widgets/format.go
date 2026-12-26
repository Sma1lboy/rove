package widgets

import (
	"encoding/json"
	"math"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/i18n"
)

func isZh() bool { return i18n.LocalePeek() == "zh" }

func clock(t time.Time) string { return t.Format("15:04") }

func shortDate(t time.Time) string {
	if isZh() {
		return t.Format("1月2日")
	}
	return t.Format("Jan 2")
}

// jsRound is JavaScript's Math.round: halves go up.
func jsRound(v float64) int { return int(math.Floor(v + 0.5)) }

func daysLeft(date, now time.Time) int {
	midnight := func(t time.Time) time.Time {
		y, mo, d := t.Local().Date()
		return time.Date(y, mo, d, 0, 0, 0, 0, time.Local)
	}
	return jsRound(midnight(date).Sub(midnight(now)).Hours() / 24)
}

// relative is Intl.RelativeTimeFormat with numeric "auto", for en and zh.
func relative(at, now time.Time) string {
	minutes := jsRound(at.Sub(now).Minutes())
	abs := max(minutes, -minutes)
	switch {
	case abs < 60:
		return relativeWords(minutes, "minute", "分钟")
	case abs < 1440:
		return relativeWords(jsRound(float64(minutes)/60), "hour", "小时")
	}
	return relativeWords(daysLeft(at, now), "day", "天")
}

func relativeWords(n int, unit, zhUnit string) string {
	abs := max(n, -n)
	zh := isZh()
	if unit == "minute" && n == 0 {
		if zh {
			return "此刻"
		}
		return "this minute"
	}
	if unit == "day" {
		words := map[int]string{-1: "yesterday", 0: "today", 1: "tomorrow"}
		if zh {
			words = map[int]string{-2: "前天", -1: "昨天", 0: "今天", 1: "明天", 2: "后天"}
		}
		if w, ok := words[n]; ok {
			return w
		}
	}
	count := strconv.Itoa(abs)
	if zh {
		if n < 0 {
			return count + zhUnit + "前"
		}
		return count + zhUnit + "后"
	}
	if abs != 1 {
		unit += "s"
	}
	if n < 0 {
		return count + " " + unit + " ago"
	}
	return "in " + count + " " + unit
}

// grouped is Number.toLocaleString for en and zh: thousands separators and at
// most three decimals.
func grouped(v float64) string {
	text := strconv.FormatFloat(math.Abs(v), 'f', 3, 64)
	whole, frac, _ := strings.Cut(text, ".")
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	if frac = strings.TrimRight(frac, "0"); frac != "" {
		whole += "." + frac
	}
	if v < 0 && whole != "0" {
		return "-" + whole
	}
	return whole
}

// valueText is String(value ?? "").
func valueText(raw json.RawMessage) string {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return ""
	}
	switch v := v.(type) {
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case bool:
		return strconv.FormatBool(v)
	}
	return ""
}

// valueNumber is Number(value ?? 0), with 0 where that would be NaN.
func valueNumber(raw json.RawMessage) float64 {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return 0
	}
	switch v := v.(type) {
	case float64:
		return v
	case string:
		n, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
			return 0
		}
		return n
	case bool:
		if v {
			return 1
		}
	}
	return 0
}
