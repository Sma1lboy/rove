package kit

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// Age is rove-web's compactAge: "12s", "5m", "3h", "2d".
func Age(ms float64) string {
	sec := math.Max(0, math.Round(ms/1000))
	if sec < 60 {
		return fmt.Sprintf("%.0fs", sec)
	}
	m := math.Round(sec / 60)
	if m < 60 {
		return fmt.Sprintf("%.0fm", m)
	}
	h := math.Round(m / 60)
	if h < 48 {
		return fmt.Sprintf("%.0fh", h)
	}
	return fmt.Sprintf("%.0fd", math.Round(h/24))
}

// Duration is rove-web's formatDuration: "90ms", "12s", "5m", "1h 3m".
func Duration(ms float64) string {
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
	if minutes%60 == 0 {
		return fmt.Sprintf("%dh", minutes/60)
	}
	return fmt.Sprintf("%dh %dm", minutes/60, minutes%60)
}

// Tokens is rove-core's compactTokens: "999", "1.2k", "34k", "5.6M", "1.25B".
func Tokens(n float64) string {
	switch {
	case n < 1000:
		return fmt.Sprintf("%.0f", n)
	case n < 1_000_000:
		return trimmed(n/1000, n < 10_000) + "k"
	case n < 1_000_000_000:
		return trimmed(n/1_000_000, n < 10_000_000) + "M"
	}
	dec := 1
	if n < 10_000_000_000 {
		dec = 2
	}
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.*f", dec, n/1_000_000_000), "0"), ".") + "B"
}

func trimmed(v float64, decimal bool) string {
	if !decimal {
		return fmt.Sprintf("%.0f", v)
	}
	return strings.TrimSuffix(fmt.Sprintf("%.1f", v), ".0")
}

// Grouped is Number.toLocaleString for en and zh: thousands separators and at
// most three decimals.
func Grouped(v float64) string {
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

// FileSize is rove-web's artifact sizeText: whole KB, then MB.
func FileSize(n int64) string {
	if n < 1048576 {
		return fmt.Sprintf("%d KB", (n+1023)/1024)
	}
	return fmt.Sprintf("%.1f MB", float64(n)/1048576)
}

// Bytes is rove-core's formatBytes: "12 B", "1.5 KB", "240 MB".
func Bytes(n int64) string {
	if n < 1024 {
		return fmt.Sprintf("%d B", n)
	}
	units := []string{"KB", "MB", "GB", "TB"}
	v, i := float64(n)/1024, 0
	for v >= 1023.5 && i < len(units)-1 {
		v, i = v/1024, i+1
	}
	if math.Round(v*10) >= 1000 {
		return fmt.Sprintf("%.0f %s", v, units[i])
	}
	return fmt.Sprintf("%.1f %s", v, units[i])
}

// fixed1 is JavaScript's +v.toFixed(1): ties round up, trailing ".0" is dropped.
func fixed1(v float64) string {
	if v*4 == math.Trunc(v*4) && v*2 != math.Trunc(v*2) {
		v += 0.01
	}
	return strings.TrimSuffix(strconv.FormatFloat(v, 'f', 1, 64), ".0")
}

// ContextTokens is the context panel's count: "620", "68.4k", "1.3M" (one
// decimal at every size, unlike Tokens).
func ContextTokens(n float64) string {
	if n >= 1_000_000 {
		return fixed1(n/1_000_000) + "M"
	}
	if n >= 1000 {
		return fixed1(n/1000) + "k"
	}
	return strconv.FormatFloat(n, 'f', -1, 64)
}

// Percent is rove-web's context share: "<0.1%", "6%", "2.6%", "34%".
func Percent(n float64) string {
	if n > 0 && n < 0.1 {
		return "<0.1%"
	}
	if n < 10 {
		return fixed1(n) + "%"
	}
	return strconv.FormatFloat(math.Floor(n+0.5), 'f', 0, 64) + "%"
}
