package usage

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type WindowView struct {
	Label       string
	Kind        string
	Percent     float64
	Shown       float64
	PercentText string
	Tone        string
	ResetText   string
	ResetsAt    *float64
	Raw         QuotaWindow
}

type AccountView struct {
	ID      string
	Label   string
	Source  string
	Also    []string
	Plan    string
	Active  bool
	Stale   bool
	Error   string
	Windows []WindowView
	Raw     []QuotaWindow
	Worst   float64
}

type GroupView struct {
	Vendor   string
	Name     string
	Via      string
	Accounts []AccountView
}

func clampPercent(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return v
}

func shownPercent(used float64, show string) float64 {
	if show == "left" {
		return 100 - clampPercent(used)
	}
	return used
}

func toneOf(used float64) string {
	if used >= 95 {
		return "crit"
	}
	if used >= 75 {
		return "warn"
	}
	return "ok"
}

func formatReset(at *float64, now float64) string {
	if at == nil || *at <= now {
		return ""
	}
	t := time.UnixMilli(int64(*at)).In(time.Local)
	clock := t.Format("15:04")
	if *at-now < 24*60*60*1000 {
		return "→ " + clock
	}
	return fmt.Sprintf("→ %d/%d %s", int(t.Month()), t.Day(), clock)
}

func dedupeWindows(windows []QuotaWindow, now float64, show string) ([]WindowView, []QuotaWindow) {
	views := make([]WindowView, 0, len(windows))
	raws := make([]QuotaWindow, 0, len(windows))
	seenText := map[string]bool{}
	var seenAt []float64
	for _, w := range windows {
		reset := formatReset(w.ResetsAt, now)
		if reset != "" {
			dup := seenText[reset]
			if !dup && w.ResetsAt != nil {
				for _, prev := range seenAt {
					if math.Abs(prev-*w.ResetsAt) <= 2*60*1000 {
						dup = true
						break
					}
				}
			}
			if dup {
				reset = ""
			} else {
				seenText[reset] = true
				if w.ResetsAt != nil {
					seenAt = append(seenAt, *w.ResetsAt)
				}
			}
		}
		shown := shownPercent(w.Percent, show)
		views = append(views, WindowView{
			Label: w.Label, Kind: w.Kind, Percent: w.Percent, Shown: shown,
			PercentText: fmt.Sprintf("%.0f%%", shown), Tone: toneOf(w.Percent),
			ResetText: reset, ResetsAt: w.ResetsAt, Raw: QuotaWindow{Kind: w.Kind, Label: w.Label, Percent: w.Percent, ResetsAt: w.ResetsAt},
		})
		raws = append(raws, w)
	}
	return views, raws
}

func quotaGroups(rows []QuotaUsage, now float64, show string) []GroupView {
	groups := make([]GroupView, 0, len(rows))
	for _, row := range rows {
		accounts := row.Accounts
		if len(accounts) == 0 {
			accounts = []QuotaAccount{{
				ID: "direct", Label: "", Source: "direct", Active: true,
				Windows: row.Windows, CapturedAt: row.CapturedAt,
			}}
		}
		views := make([]AccountView, 0, len(accounts))
		for _, acc := range accounts {
			if len(acc.Windows) == 0 && acc.Error == "" {
				continue
			}
			windows, raws := dedupeWindows(acc.Windows, now, show)
			views = append(views, AccountView{
				ID: acc.ID, Label: acc.Label, Source: acc.Source, Also: acc.Also,
				Plan: acc.Plan, Active: acc.Active, Stale: acc.Stale, Error: acc.Error,
				Windows: windows, Raw: raws,
			})
		}
		if len(views) > 0 {
			groups = append(groups, GroupView{Vendor: row.Vendor, Name: row.Name, Via: row.Via, Accounts: views})
		}
	}
	return groups
}

var windowLabel = regexp.MustCompile(`^(\d+)\s*(h|d)$`)

func runwayFull(win QuotaWindow, now float64) (float64, bool) {
	m := windowLabel.FindStringSubmatch(strings.TrimSpace(win.Label))
	if m == nil || win.ResetsAt == nil || win.Percent <= 0 {
		return 0, false
	}
	n, _ := strconv.Atoi(m[1])
	length := float64(n) * 3_600_000
	if m[2] == "d" {
		length *= 24
	}
	elapsed := length - (*win.ResetsAt - now)
	if elapsed < length*0.1 || elapsed > length {
		return 0, false
	}
	if win.Percent >= 100 {
		return now, true
	}
	at := now + ((100-win.Percent)/win.Percent)*elapsed
	if at < *win.ResetsAt {
		return at, true
	}
	return 0, false
}

func untilText(ms float64) string {
	minutes := int(math.Round(math.Max(0, ms) / 60000))
	if minutes < 60 {
		return fmt.Sprintf("%dm", minutes)
	}
	if minutes < 48*60 {
		return fmt.Sprintf("%dh", int(math.Round(float64(minutes)/60)))
	}
	return fmt.Sprintf("%dd", int(math.Round(float64(minutes)/1440)))
}

func paceText(at, now float64) string {
	if at-now < 20*3_600_000 {
		return time.UnixMilli(int64(at)).In(time.Local).Format("15:04")
	}
	return weekdayClock(time.UnixMilli(int64(at)).In(time.Local))
}

func groupSize(g GroupView) int {
	n := 0
	for _, a := range g.Accounts {
		n += len(a.Windows)
	}
	return n
}

func accountName(r AccountView, masked bool) string {
	name := r.Label
	if name == "" {
		return i18nT("usage.source." + r.Source)
	}
	if masked {
		return maskName(name)
	}
	return name
}

func maskName(name string) string {
	at := strings.LastIndex(name, "@")
	head := name
	suffix := ""
	if at > 0 {
		head = name[:at]
		suffix = name[at:]
	}
	r := []rune(head)
	if len(r) > 2 {
		r = r[:2]
	}
	return string(r) + "•••" + suffix
}

func accountTags(r AccountView, via bool) string {
	parts := []string{}
	if r.Plan != "" {
		parts = append(parts, r.Plan)
	}
	if r.Label != "" && !via {
		parts = append(parts, i18nT("usage.source."+r.Source))
	}
	for _, src := range r.Also {
		if via && src == "magpie" {
			continue
		}
		parts = append(parts, i18nT("usage.source."+src))
	}
	if r.Error != "" {
		parts = append(parts, i18nT("usage.readFailed"))
	} else if r.Stale {
		parts = append(parts, i18nT("usage.stale"))
	}
	return strings.Join(parts, " · ")
}

func coreLabels(rows []AccountView, lead int) []string {
	seen := map[string]bool{}
	var out []string
	for _, r := range rows {
		for i, w := range r.Raw {
			kind := w.Kind
			if i < len(r.Windows) {
				kind = r.Windows[i].Kind
			}
			if kind != "session" && kind != "weekly_all" {
				continue
			}
			label := w.Label
			if i < len(r.Windows) {
				label = r.Windows[i].Label
			}
			if label != "" && !seen[label] {
				seen[label] = true
				out = append(out, label)
			}
		}
	}
	if len(out) == 0 && lead < len(rows) {
		for _, w := range rows[lead].Windows {
			if w.Label != "" && len(out) < 2 {
				out = append(out, w.Label)
			}
		}
	}
	if len(out) > 2 {
		out = out[:2]
	}
	return out
}

func findWindow(r AccountView, label string) *WindowView {
	for i := range r.Windows {
		if r.Windows[i].Label == label {
			return &r.Windows[i]
		}
	}
	return nil
}

func tightWindow(r AccountView, labels []string) *WindowView {
	var best *WindowView
	for i := range r.Windows {
		w := &r.Windows[i]
		skip := false
		for _, l := range labels {
			if l == w.Label {
				skip = true
				break
			}
		}
		if skip || w.Tone == "ok" {
			continue
		}
		used := 0.0
		if i < len(r.Raw) {
			used = r.Raw[i].Percent
		}
		if best == nil || used > best.Percent {
			best = w
		}
	}
	return best
}
