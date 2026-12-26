package usage

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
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

func quotaToneColor(pal theme.Palette, tone string, label bool) s.Color {
	switch tone {
	case "crit":
		if label {
			return pal.Error
		}
		return pal.Error
	case "warn":
		return pal.Warning
	}
	if label {
		return pal.Muted
	}
	return pal.Success
}

func usageTrack(app *state.App, win WindowView, height float32) ui.Element {
	fig := float32(clampPercent(win.Shown) / 100)
	return ui.Box().Style(s.Width(s.Fill), s.Height(height), s.MinHeight(height)).Draw(func(p *ui.Painter, r ui.Rect) {
		w := r.W
		if w <= 0 {
			return
		}
		cur := app.Palette.Peek()
		color := quotaToneColor(cur, win.Tone, false)
		p.Fill(ui.Rect{X: r.X, Y: r.Y, W: w, H: r.H}, color.Alpha(0.18), r.H/2)
		fw := w * fig
		if fw > 0 {
			p.Fill(ui.Rect{X: r.X, Y: r.Y, W: fw, H: r.H}, color, r.H/2)
		}
	})
}

func quotaSection(app *state.App, m *Model) {
	loaded := m.QuotaLoaded.Get()
	errText := m.QuotaErr.Get()
	rows := m.Quota.Get()
	show := m.Show.Get()
	masked := m.Masked.Get()
	groups := quotaGroups(rows, float64(time.Now().UnixMilli()), show)
	if !loaded {
		sectionTitle(app, i18nT("usage.quota"))
		pendingRows(app, 3, 46)
		return
	}
	if len(rows) == 0 {
		if errText != "" {
			sectionTitle(app, i18nT("usage.quota"))
			sectionError(app, m, errText, "usage-retry-quota", m.loadQuota)
		}
		return
	}
	if len(groups) == 0 && errText == "" {
		return
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
			sectionHeading(app, i18nT("usage.quota"))
			ui.Box().Style(s.Grow(1))
			ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Row().Style(s.Radius(8), s.Padding(2), s.Gap(2), s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
					for _, pick := range []string{"used", "left"} {
						key := "usage-show:" + pick
						active := show == pick
						labelKey := "usage.showUsed"
						if pick == "left" {
							labelKey = "usage.showLeft"
						}
						p := pick
						ui.Box().Style(
							s.Padding(4, 10), s.Radius(6), s.Cursor(s.CursorPointer),
							s.Background(func() s.Color {
								if active {
									return app.Palette.Get().Accent
								}
								return s.Transparent
							}),
						).OnClick(func() { m.SetShow(p) }).Key(key).Role(ui.RoleButton).
							Label(func() string { return i18nT(labelKey) }).Children(func() {
							ui.Text(func() string { return i18nT(labelKey) }).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color {
									if active {
										return app.Palette.Get().Paper
									}
									return app.Palette.Get().Muted
								}),
							)
						})
					}
				})
				maskLabel := "usage.maskNames"
				if masked {
					maskLabel = "usage.showNames"
				}
				ui.Box().Style(
					s.Width(28), s.Height(28), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer), s.Background(func() s.Color {
						if masked {
							return app.Palette.Get().AccentSoft
						}
						return s.Transparent
					}),
				).OnClick(m.ToggleMasked).Key("usage-mask").Role(ui.RoleButton).
					Label(func() string { return i18nT(maskLabel) }).Children(func() {
					icons.Icon("ghost").Style(s.Width(15), s.Height(15), s.TextColor(func() s.Color {
						p := app.Palette.Get()
						if masked {
							return p.Accent
						}
						return p.Muted
					}))
				})
			})
		})
		if errText != "" {
			sectionError(app, m, errText, "usage-retry-quota", m.loadQuota)
		}
		sorted := append([]GroupView(nil), groups...)
		sort.SliceStable(sorted, func(i, j int) bool {
			return groupSize(sorted[i]) > groupSize(sorted[j])
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Wrap(true), s.Align(s.Start)).Children(func() {
			for _, g := range sorted {
				quotaCard(app, m, g, show, masked)
			}
		})
	})
}

func groupSize(g GroupView) int {
	n := 0
	for _, a := range g.Accounts {
		n += len(a.Windows)
	}
	return n
}

func quotaCard(app *state.App, m *Model, g GroupView, show string, masked bool) {
	rows := append([]AccountView(nil), g.Accounts...)
	for i := range rows {
		wins := rows[i].Raw
		core := make([]QuotaWindow, 0, len(wins))
		for _, w := range wins {
			if w.Kind == "session" || w.Kind == "weekly_all" {
				core = append(core, w)
			}
		}
		if len(core) == 0 {
			core = wins
		}
		worst := 0.0
		for _, w := range core {
			if w.Percent > worst {
				worst = w.Percent
			}
		}
		rows[i].Worst = worst
	}
	sort.SliceStable(rows, func(i, j int) bool {
		ei, ej := rows[i].Error != "", rows[j].Error != ""
		if ei != ej {
			return !ei
		}
		if rows[i].Active != rows[j].Active {
			return rows[i].Active
		}
		return rows[i].Worst < rows[j].Worst
	})
	lead := 0
	for i, r := range rows {
		if r.Active {
			lead = i
			break
		}
	}
	foldKey := func(kind, id string) string { return "quota:" + kind + ":" + g.Vendor + ":" + id }
	expanded := func(i int) bool {
		id := rows[i].ID
		if i == lead {
			return !m.Fold(foldKey("leadflip", id))
		}
		return m.Fold(foldKey("acct", id))
	}
	flip := func(i int) {
		id := rows[i].ID
		if i == lead {
			m.ToggleFold(foldKey("leadflip", id))
		} else {
			m.ToggleFold(foldKey("acct", id))
		}
	}
	var live, spent []int
	for i := range rows {
		if rows[i].Worst < 100 {
			live = append(live, i)
		} else {
			spent = append(spent, i)
		}
	}
	moreOpen := m.Fold("quota:more:" + g.Vendor)
	spentOpen := m.Fold("quota:spent:" + g.Vendor)
	shown := make([]int, 0, len(rows))
	if moreOpen || len(live) <= 8 {
		shown = append(shown, live...)
	} else {
		shown = append(shown, live[:5]...)
	}
	if spentOpen {
		shown = append(shown, spent...)
	}

	labels := coreLabels(rows, lead)
	read := 0
	for _, r := range rows {
		if r.Error == "" {
			read++
		}
	}

	ui.Column().Style(
		s.Width(360), s.MaxWidth(s.Percent(100)), s.Padding(12, 14), s.Radius(10), s.Gap(8),
		s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			name := g.Name
			if name == "" {
				name = m.EngineName(g.Vendor)
			}
			ui.Text(strings.ToUpper(name)).Style(
				s.FontSize(typeScale(app).Meta), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			tags := []string{}
			if g.Via == "magpie" {
				tags = append(tags, i18nT("usage.viaMagpie"))
			}
			if len(rows) > 1 {
				tags = append(tags, fillT("usage.accounts", "count", strconv.Itoa(len(rows))))
			}
			if len(tags) > 0 {
				ui.Text(strings.Join(tags, " · ")).Style(
					s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if read > 1 && len(labels) > 0 {
			ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
				ui.Text(fill("usage.allAccounts", "count", strconv.Itoa(read))).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Row().Style(s.Grow(1), s.Justify(s.End), s.Gap(8)).Children(func() {
					for _, label := range labels {
						var avg *WindowView
						var sum float64
						n := 0
						for _, r := range rows {
							for i, w := range r.Raw {
								if w.Label == label {
									sum += w.Percent
									n++
									_ = i
								}
							}
						}
						if n > 0 {
							used := math.Round(sum / float64(n))
							shownPct := shownPercent(used, show)
							avg = &WindowView{Label: label, Percent: used, Shown: shownPct, PercentText: fmt.Sprintf("%.0f%%", shownPct), Tone: toneOf(used)}
						}
						quotaCell(app, label, avg)
					}
				})
			})
		}
		if len(rows) == 1 {
			quotaWindows(app, rows[0], false)
		} else {
			for _, idx := range shown {
				r := rows[idx]
				open := expanded(idx)
				ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
					ui.Row().Style(
						s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Cursor(s.CursorPointer),
						s.Padding(4, 2), s.Radius(6),
					).OnClick(func() { flip(idx) }).Key("usage-acct:" + g.Vendor + ":" + r.ID).
						Role(ui.RoleButton).Label(accountName(r, masked)).Children(func() {
						chevronIcon(app, open, 12)
						ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
							blur, opacity := float32(0), float32(1)
							if masked && r.Label != "" {
								blur, opacity = 5, 0.85
							}
							ui.Text(func() string { return accountName(r, false) }).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Blur(blur), s.Opacity(opacity),
								s.TextColor(func() s.Color {
									if r.Active {
										return app.Palette.Get().Ink
									}
									return app.Palette.Get().Muted
								}),
							)
							if r.Active {
								ui.Text(func() string { return i18nT("usage.inUse") }).Style(
									s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Success }),
								)
							}
							if tags := accountTags(r, g.Via == "magpie"); tags != "" {
								ui.Text(tags).Style(
									s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							}
						})
						if !open {
							tight := tightWindow(r, labels)
							ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
								if tight != nil {
									parts := strings.Split(tight.Label, " · ")
									ui.Text(parts[len(parts)-1]+" "+tight.PercentText).Style(
										s.FontSize(typeScale(app).Meta), s.SingleLine(true),
										s.TextColor(func() s.Color { return quotaToneColor(app.Palette.Get(), tight.Tone, true) }),
									)
								}
								for _, label := range labels {
									quotaCell(app, label, findWindow(r, label))
								}
							})
						}
					})
					if open {
						quotaWindows(app, r, true)
					}
				})
			}
		}
		if len(live) > 8 {
			label := fill("usage.accountsMore", "count", strconv.Itoa(len(live)-5))
			if moreOpen {
				label = i18nT("usage.accountsFewer")
			}
			linkButton(app, "usage-more-accounts:"+g.Vendor, func() string { return label }, func() { m.ToggleFold("quota:more:" + g.Vendor) }, app.Palette.Get().Accent)
		}
		if len(spent) > 0 && len(rows) > 1 {
			key := "usage.atFull"
			if spentOpen {
				key = "usage.atFullHide"
			}
			linkButton(app, "usage-spent:"+g.Vendor, func() string { return fill(key, "count", strconv.Itoa(len(spent))) }, func() {
				m.ToggleFold("quota:spent:" + g.Vendor)
			}, app.Palette.Get().Accent)
		}
	})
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

func quotaCell(app *state.App, label string, view *WindowView) {
	if view == nil {
		return
	}
	width := float32(78)
	ui.Row().Style(s.Width(width), s.Gap(4), s.Align(s.Center)).Children(func() {
		ui.Text(label).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Box().Style(s.Width(28), s.Height(3)).Children(func() {
			ui.Box().Style(s.Width(28), s.Height(3)).Draw(func(p *ui.Painter, r ui.Rect) {
				cur := app.Palette.Peek()
				tone := quotaToneColor(cur, view.Tone, false)
				p.Fill(ui.Rect{X: r.X, Y: r.Y, W: r.W, H: r.H}, tone.Alpha(0.18), r.H/2)
				p.Fill(ui.Rect{X: r.X, Y: r.Y, W: r.W * float32(clampPercent(view.Shown)/100), H: r.H}, tone, r.H/2)
			})
		})
		ui.Text(view.PercentText).Style(
			s.FontSize(typeScale(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return quotaToneColor(app.Palette.Get(), view.Tone, true) }),
		)
	})
}

func quotaWindows(app *state.App, r AccountView, inset bool) {
	dated := false
	for _, w := range r.Windows {
		if w.ResetText != "" {
			dated = true
			break
		}
	}
	now := float64(time.Now().UnixMilli())
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(5), s.Padding(4, 10, 4, 10),
	).Children(func() {
		if r.Error != "" {
			ui.Text(func() string { return i18nT("usage.readFailedHint") }).Style(
				s.FontSize(typeScale(app).Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}
		for _, w := range r.Windows {
			win := w
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
					ui.Text(win.Label).Style(
						s.FontSize(typeScale(app).Meta), s.Width(110), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					usageTrack(app, win, 3)
					ui.Text(win.PercentText).Style(
						s.FontSize(typeScale(app).Meta), s.Width(44), s.SingleLine(true),
						s.TextColor(func() s.Color { return quotaToneColor(app.Palette.Get(), win.Tone, true) }),
					)
				})
				if dated && win.ResetText != "" && win.ResetsAt != nil {
					txt := strings.TrimLeftFunc(win.ResetText, func(r rune) bool {
						return r != '0' && r != '1' && r != '2' && r != '3' && r != '4' && r != '5' && r != '6' && r != '7' && r != '8' && r != '9'
					})
					ui.Text(func() string {
						return fillT("usage.resets", "time", txt, "until", untilText(*win.ResetsAt-now))
					}).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}
				if win.Percent < 100 {
					if at, ok := runwayFull(win.Raw, now); ok {
						ui.Text(func() string {
							return fillT("usage.full", "time", paceText(at, now))
						}).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
					}
				}
			})
		}
	})
	if inset {
		ui.Box()
	}
}
