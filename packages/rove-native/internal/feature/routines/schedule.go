package routines

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

var eventKinds = []string{"ci_failed", "pr_review_requested", "issue_opened", "webhook", "local"}

var intervalChoices = []string{
	"5 minute", "10 minute", "15 minute", "30 minute",
	"1 hour", "2 hour", "3 hour", "4 hour", "6 hour", "8 hour", "12 hour",
}

var dowCodes = []string{"MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"}

type SchedulePick struct {
	Kind  string
	Unit  string
	Every int
	Days  []int
	Day   int
	Time  string
}

func weekdayMask(days ...int) int {
	mask := 0
	for _, d := range days {
		mask |= 1 << d
	}
	return mask
}

func maskDays(mask int) []int {
	out := []int{}
	for _, d := range []int{1, 2, 3, 4, 5, 6, 0} {
		if mask&(1<<d) != 0 {
			out = append(out, d)
		}
	}
	return out
}

func dowCode(day int) string {
	idx := (day + 6) % 7
	if idx < 0 || idx >= len(dowCodes) {
		return "MON"
	}
	return dowCodes[idx]
}

func dayFromCode(code string) (int, bool) {
	code = strings.ToUpper(strings.TrimSpace(code))
	switch code {
	case "SUN", "0", "7":
		return 0, true
	case "MON", "1":
		return 1, true
	case "TUE", "2":
		return 2, true
	case "WED", "3":
		return 3, true
	case "THU", "4":
		return 4, true
	case "FRI", "5":
		return 5, true
	case "SAT", "6":
		return 6, true
	}
	return 0, false
}

func mondayFirst(days []int) []int {
	out := append([]int(nil), days...)
	sort.Slice(out, func(i, j int) bool {
		return (out[i]+6)%7 < (out[j]+6)%7
	})
	return out
}

func writeSchedule(p SchedulePick) string {
	if p.Kind == "interval" {
		step := "*"
		if p.Every > 1 {
			step = fmt.Sprintf("*/%d", p.Every)
		}
		if p.Unit == "minute" {
			return step + " * * * *"
		}
		return "0 " + step + " * * *"
	}
	hour, minute := 0, 0
	if parts := strings.Split(strings.TrimSpace(p.Time), ":"); len(parts) == 2 {
		hour, _ = strconv.Atoi(parts[0])
		minute, _ = strconv.Atoi(parts[1])
	}
	at := fmt.Sprintf("%d %d", minute, hour)
	if p.Kind == "monthly" {
		return fmt.Sprintf("%s %d * *", at, p.Day)
	}
	days := "*"
	switch p.Kind {
	case "weekdays":
		days = "MON-FRI"
	case "weekly":
		codes := make([]string, 0, len(p.Days))
		for _, d := range mondayFirst(p.Days) {
			codes = append(codes, dowCode(d))
		}
		days = strings.Join(codes, ",")
	}
	return fmt.Sprintf("%s * * %s", at, days)
}

func splitFields(expr string) []string {
	return strings.Fields(strings.TrimSpace(expr))
}

func isIntField(s string, lo, hi int) (int, bool) {
	n, err := strconv.Atoi(s)
	if err != nil || n < lo || n > hi {
		return 0, false
	}
	return n, true
}

func readSchedule(expr string) *SchedulePick {
	f := splitFields(expr)
	if len(f) != 5 || f[3] != "*" {
		return nil
	}
	minF, hourF, domF, dowF := f[0], f[1], f[2], f[4]
	if hourF == "*" {
		if minF == "*" || strings.HasPrefix(minF, "*/") {
			every := 1
			if strings.HasPrefix(minF, "*/") {
				n, ok := isIntField(strings.TrimPrefix(minF, "*/"), 2, 59)
				if !ok || 60%n != 0 {
					return nil
				}
				every = n
			}
			if domF != "*" || dowF != "*" {
				return nil
			}
			return &SchedulePick{Kind: "interval", Unit: "minute", Every: every}
		}
		return nil
	}
	if strings.HasPrefix(hourF, "*/") {
		n, ok := isIntField(strings.TrimPrefix(hourF, "*/"), 2, 23)
		if !ok || 24%n != 0 || minF != "0" || domF != "*" || dowF != "*" {
			return nil
		}
		return &SchedulePick{Kind: "interval", Unit: "hour", Every: n}
	}
	minute, ok1 := isIntField(minF, 0, 59)
	hour, ok2 := isIntField(hourF, 0, 23)
	if !ok1 || !ok2 {
		return nil
	}
	at := fmt.Sprintf("%02d:%02d", hour, minute)
	if domF == "*" && dowF == "*" {
		return &SchedulePick{Kind: "daily", Time: at}
	}
	if domF == "*" && strings.EqualFold(dowF, "MON-FRI") {
		return &SchedulePick{Kind: "weekdays", Time: at}
	}
	if day, ok := isIntField(domF, 1, 31); ok && dowF == "*" {
		return &SchedulePick{Kind: "monthly", Day: day, Time: at}
	}
	if domF == "*" && !strings.ContainsAny(dowF, "*-") {
		var days []int
		for _, part := range strings.Split(dowF, ",") {
			d, ok := dayFromCode(part)
			if !ok {
				return nil
			}
			days = append(days, d)
		}
		if len(days) == 0 {
			return nil
		}
		return &SchedulePick{Kind: "weekly", Days: mondayFirst(days), Time: at}
	}
	if domF == "*" && strings.Contains(dowF, "-") {
		parts := strings.Split(dowF, "-")
		if len(parts) == 2 {
			a, okA := dayFromCode(parts[0])
			b, okB := dayFromCode(parts[1])
			if okA && okB && a == 1 && b == 5 {
				return &SchedulePick{Kind: "weekdays", Time: at}
			}
		}
	}
	return nil
}

func describeSchedule(expr string) string {
	p := readSchedule(expr)
	if p == nil {
		return ""
	}
	at := fill("routines.schedule.atClock", "time", p.Time)
	switch p.Kind {
	case "interval":
		if p.Unit == "minute" {
			if p.Every <= 1 {
				return i18nPeek("routines.schedule.everyMinute")
			}
			return fill("routines.schedule.everyMinutes", "n", strconv.Itoa(p.Every))
		}
		if p.Every <= 1 {
			return i18nPeek("routines.everyHour")
		}
		return fill("routines.schedule.everyHours", "n", strconv.Itoa(p.Every))
	case "monthly":
		return fill("routines.schedule.monthly", "day", strconv.Itoa(p.Day), "at", at)
	case "daily":
		return fill("routines.schedule.daily", "at", at)
	case "weekdays":
		return fill("routines.schedule.weekdays", "at", at)
	case "weekly":
		days := mondayFirst(p.Days)
		if len(days) == 7 {
			return fill("routines.schedule.daily", "at", at)
		}
		if len(days) == 2 && days[0] == 6 && days[1] == 0 {
			return fill("routines.schedule.weekends", "at", at)
		}
		names := make([]string, 0, len(days))
		for _, d := range days {
			names = append(names, i18nPeek("routines.dow."+dowCode(d)))
		}
		return fill("routines.schedule.onWeekday", "weekday", strings.Join(names, i18nPeek("routines.dowAnd")), "at", at)
	}
	return ""
}

func i18nPeek(key string) string {
	return fill(key)
}

func cronShapeValid(expr string) bool {
	f := splitFields(expr)
	if len(f) != 5 || len(expr) > 120 {
		return false
	}
	for _, field := range f {
		if field == "" {
			return false
		}
		for _, r := range field {
			if unicode.IsDigit(r) || unicode.IsLetter(r) {
				continue
			}
			if strings.ContainsRune("*/,-?#", r) {
				continue
			}
			return false
		}
	}
	return true
}

func intervalLabel(id string) string {
	parts := strings.SplitN(id, " ", 2)
	if len(parts) != 2 {
		return id
	}
	n, _ := strconv.Atoi(parts[0])
	if n == 1 && parts[1] == "hour" {
		return i18nPeek("routines.everyHour")
	}
	if parts[1] == "minute" {
		return fill("routines.everyMinuteN", "n", parts[0])
	}
	return fill("routines.everyHourN", "n", parts[0])
}
