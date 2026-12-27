package routines

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/i18n"
)

func parseISO(s string) time.Time {
	if s == "" {
		return time.Time{}
	}
	if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
		return t
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t
	}
	return time.Time{}
}

func whenText(now time.Time, iso string) string {
	t := parseISO(iso)
	if t.IsZero() {
		return "—"
	}
	delta := t.Sub(now)
	ahead := delta >= 0
	abs := delta
	if abs < 0 {
		abs = -abs
	}
	minutes := int(abs.Minutes())
	hours := minutes / 60
	switch {
	case minutes < 1:
		if ahead {
			return i18n.Peek("routines.when.now")
		}
		return i18n.Peek("routines.when.justNow")
	case minutes < 60:
		key := "routines.when.minutesAgo"
		if ahead {
			key = "routines.when.inMinutes"
		}
		return fill(key, "n", fmt.Sprint(minutes))
	case hours < 24:
		key := "routines.when.hoursAgo"
		if ahead {
			key = "routines.when.inHours"
		}
		return fill(key, "n", fmt.Sprint(hours))
	}
	return dayLabel(t, now)
}

func localeEn() bool {
	return i18n.Peek("routines.locale") == "en"
}

func weekdayShort(t time.Time) string {
	if localeEn() {
		return t.Format("Mon")
	}
	return [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[t.Weekday()]
}

func localizedDay(t time.Time, year bool) string {
	if localeEn() {
		if year {
			return t.Format("Jan 2, 2006")
		}
		return t.Format("Jan 2")
	}
	if year {
		return fmt.Sprintf("%d年%d月%d日", t.Year(), int(t.Month()), t.Day())
	}
	return fmt.Sprintf("%d月%d日", int(t.Month()), t.Day())
}

func weekdayDayClock(t time.Time, year bool) string {
	clock := t.Format("15:04")
	if localeEn() {
		if year {
			return fmt.Sprintf("%s, %s, %s", t.Format("Mon"), t.Format("Jan 2, 2006"), clock)
		}
		return fmt.Sprintf("%s, %s, %s", t.Format("Mon"), t.Format("Jan 2"), clock)
	}
	return fmt.Sprintf("%s%s %s", localizedDay(t, year), weekdayShort(t), clock)
}

func needsYear(at, now time.Time) bool {
	return at.Sub(now) >= 180*24*time.Hour
}

func capitalize(text string) string {
	r := []rune(text)
	if len(r) == 0 {
		return text
	}
	if r[0] >= 'a' && r[0] <= 'z' {
		r[0] = r[0] - 'a' + 'A'
	}
	return string(r)
}

func dayLabel(t, now time.Time) string {
	lt, ln := t.In(time.Local), now.In(time.Local)
	return localizedDay(lt, lt.Year() != ln.Year())
}

func nextRunText(iso string, now time.Time, zone PreviewReply) string {
	t := parseISO(iso)
	if t.IsZero() {
		return "—"
	}
	loc := time.Local
	if zone.TimeZone != "" {
		if z, err := time.LoadLocation(zone.TimeZone); err == nil {
			loc = z
		}
	}
	parts := []string{}
	if t.Sub(now) < 24*time.Hour {
		parts = append(parts, capitalize(whenText(now, iso)))
	}
	lt := t.In(loc)
	parts = append(parts, weekdayDayClock(lt, needsYear(t, now)))
	if zone.TimeZone != "" && zone.TimeZone != time.Local.String() {
		parts = append(parts, fill("routines.zone", "computer", zone.Computer, "zone", zone.TimeZone))
	}
	return strings.Join(parts, " · ")
}

func fill(key string, kv ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func fillT(key string, kv ...string) string {
	s := i18n.T(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func repoLabel(m *Model, repo string) string {
	if repo == "" {
		return i18n.Peek("routines.noProject")
	}
	parts := strings.Split(strings.TrimRight(repo, "/"), "/")
	if len(parts) > 0 && parts[len(parts)-1] != "" {
		return parts[len(parts)-1]
	}
	return repo
}

func routineEngineText(a Automation, nameOf func(string) string, unset string) (full, short string, ok bool) {
	if a.Script != nil || a.Target != nil {
		return "", "", false
	}
	name := unset
	if a.Vendor != "" {
		name = nameOf(a.Vendor)
	}
	parts := []string{name}
	if a.Model != "" {
		parts = append(parts, a.Model)
	}
	if a.ModelEffort != "" {
		parts = append(parts, a.ModelEffort)
	}
	short = name
	if a.Model != "" {
		short = a.Model
	}
	return strings.Join(parts, " · "), short, true
}

func runErrorText(err string) (summary, full string) {
	if err == "" {
		return "", ""
	}
	start := strings.Index(err, "{")
	end := strings.LastIndex(err, "}")
	if start < 0 || end <= start {
		return err, err
	}
	var value any
	if json.Unmarshal([]byte(err[start:end+1]), &value) != nil {
		return err, err
	}
	prefix := strings.TrimSpace(err[:start])
	inner := value
	if obj, ok := value.(map[string]any); ok {
		if e, ok := obj["error"]; ok {
			inner = e
		}
	}
	said := ""
	if obj, ok := inner.(map[string]any); ok {
		msg, _ := obj["message"].(string)
		code, _ := obj["code"].(string)
		if msg != "" {
			if code != "" {
				said = code + ": " + msg
			} else {
				said = msg
			}
		}
	}
	prefix = strings.TrimSuffix(prefix, ":")
	if said != "" {
		if prefix != "" {
			return prefix + " — " + said, prefix + "\n" + err[start:end+1]
		}
		return said, err
	}
	return err, err
}

func responseDisplay(text string) string {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return text
	}
	if trimmed[0] != '[' && trimmed[0] != '{' {
		return text
	}
	var v any
	if json.Unmarshal([]byte(trimmed), &v) != nil {
		return text
	}
	pretty, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return text
	}
	return string(pretty)
}

func (m *Model) taskLabel(id string) string {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			if t.Label != "" {
				return t.Label
			}
			return t.Title
		}
	}
	return id
}

func (m *Model) deliversText(a Automation) string {
	if a.Target != nil {
		return fill("routines.targetExisting", "task", m.taskLabel(a.Target.TaskID), "tab", a.Target.TabID)
	}
	if a.PersistentSession {
		if a.NewConversation {
			return i18n.Peek("routines.targetStandingNew")
		}
		return i18n.Peek("routines.targetStanding")
	}
	return i18n.Peek("routines.targetFresh")
}

func (m *Model) engineName(id string) string {
	for _, e := range m.Engines.Peek() {
		if e.ID == id && e.Name != "" {
			return e.Name
		}
	}
	return id
}
