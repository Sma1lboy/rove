package usage

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"

	s "github.com/egoist/mygo/style"
)

const (
	foldOver = 8
	foldTo   = 5
)

func quotaToneColor(pal theme.Palette, tone string, label bool) s.Color {
	switch tone {
	case "crit":
		return pal.Error
	case "warn":
		return pal.Warning
	}
	if label {
		return pal.Muted
	}
	return pal.Success
}

func toneText(app *state.App, value, tone string) ui.Element {
	return ui.Text(value).Style(
		s.SingleLine(true),
		s.TextColor(func() s.Color { return quotaToneColor(app.Palette.Get(), tone, true) }),
	)
}

func usageTrack(app *state.App, view WindowView) ui.Element {
	return ui.Box().Style(s.Width(s.Fill), s.Height(3)).Draw(func(p *ui.Painter, r ui.Rect) {
		color := quotaToneColor(app.Palette.Peek(), view.Tone, false)
		p.Fill(r, color.Alpha(0.18), r.H/2)
		if w := r.W * float32(clampPercent(view.Shown)/100); w > 0 {
			p.Fill(ui.Rect{X: r.X, Y: r.Y, W: w, H: r.H}, color, r.H/2)
		}
	})
}

func quotaWithRule(app *state.App, m *Model) {
	rows := m.Quota.Get()
	stale := m.QuotaStale.Get()
	show := m.Show.Get()
	masked := m.Masked.Get()
	groups := quotaGroups(rows, float64(time.Now().UnixMilli()), show)
	if len(groups) == 0 {
		return
	}
	sort.SliceStable(groups, func(i, j int) bool { return groupSize(groups[i]) > groupSize(groups[j]) })
	ruleLine(app)
	staleBlock(m, stale, func() {
		headRow(app, i18nP("usage.quota"), func() {
			ui.Row().Style(s.Gap(ch(app)), s.Align(s.Center)).Children(func() {
				ui.Row().Label(func() string { return i18nT("usage.showLabel") }).Children(func() {
					kit.Segmented(app, "usage-show", show, []kit.Pick{
						{Value: "used", Label: func() string { return i18nT("usage.showUsed") }},
						{Value: "left", Label: func() string { return i18nT("usage.showLeft") }},
					}, m.SetShow)
				})
				eye := eyeIcon
				if masked {
					eye = eyeOffIcon
				}
				kit.IconButton(app, kit.IconButtonProps{
					Key: "usage-mask", SVG: eye, OnClick: m.ToggleMasked,
					Active: func() bool { return masked },
					Label:  func() string { return i18nT("usage.maskNames") },
				})
			})
		})
		split := columnBreak(groups)
		ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(16), s.Align(s.Start)).Children(func() {
			for _, column := range [][]GroupView{groups[:split], groups[split:]} {
				ui.Column().Style(s.Grow(1), s.Basis(0), s.MinWidth(min(56*ch(app), 420)), s.Gap(16)).Children(func() {
					for _, g := range column {
						quotaCard(app, m, g, show, masked)
					}
				})
			}
		})
	})
}

// columnBreak is where the second column starts, as CSS columns balance cards
// that read down one column and then the next.
func columnBreak(groups []GroupView) int {
	total := 0
	for _, g := range groups {
		total += groupSize(g) + 2
	}
	left := 0
	for i, g := range groups {
		height := groupSize(g) + 2
		if i > 0 && 2*left+height > total {
			return i
		}
		left += height
	}
	return len(groups)
}

// cardRows orders the accounts: readable first, then the one in use, then the
// least used.
func cardRows(g GroupView) []AccountView {
	rows := append([]AccountView(nil), g.Accounts...)
	for i := range rows {
		core := make([]QuotaWindow, 0, len(rows[i].Raw))
		for _, w := range rows[i].Raw {
			if w.Kind == "session" || w.Kind == "weekly_all" {
				core = append(core, w)
			}
		}
		if len(core) == 0 {
			core = rows[i].Raw
		}
		worst := 0.0
		for _, w := range core {
			worst = max(worst, w.Percent)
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
	return rows
}

func averageWindow(rows []AccountView, label, show string) *WindowView {
	sum, n := 0.0, 0
	for _, r := range rows {
		for _, w := range r.Raw {
			if w.Label == label {
				sum += w.Percent
				n++
			}
		}
	}
	if n == 0 {
		return nil
	}
	used := math.Round(sum / float64(n))
	shown := shownPercent(used, show)
	return &WindowView{Label: label, Percent: used, Shown: shown, PercentText: fmt.Sprintf("%.0f%%", shown), Tone: toneOf(used)}
}

func quotaCard(app *state.App, m *Model, g GroupView, show string, masked bool) {
	rows := cardRows(g)
	lead := 0
	for i, r := range rows {
		if r.Active {
			lead = i
			break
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
	moreKey, spentKey := "quota:more:"+g.Vendor, "quota:spent:"+g.Vendor
	moreOpen, spentOpen := m.Fold(moreKey), m.Fold(spentKey)
	shown := live
	if !moreOpen && len(live) > foldOver {
		shown = live[:foldTo]
	}
	if spentOpen {
		shown = append(append([]int(nil), shown...), spent...)
	}
	labels := coreLabels(rows, lead)
	read := 0
	for _, r := range rows {
		if r.Error == "" {
			read++
		}
	}
	name := g.Name
	if name == "" {
		name = m.EngineName(g.Vendor)
	}

	ui.Column().Style(
		s.MinWidth(0), s.Padding(16), s.Radius(12), s.Gap(8),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Gap(2*ch(app)), s.Justify(s.SpaceBetween), s.Align(s.Baseline)).Children(func() {
			heading(app, name).Style(s.TextColor(tint(app, inkC)), s.MinWidth(0), s.Shrink(1))
			tags := []string{}
			if g.Via == "magpie" {
				tags = append(tags, i18nP("usage.viaMagpie"))
			}
			if len(rows) > 1 {
				tags = append(tags, fill("usage.accounts", "count", strconv.Itoa(len(rows))))
			}
			text(app, strings.Join(tags, " · "), subtleC)
		})
		if read > 1 {
			ui.Row().Style(
				s.Gap(2*ch(app)), s.Align(s.Center), s.Padding(2, ch(app), 8, ch(app)),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				text(app, fill("usage.allAccounts", "count", strconv.Itoa(read)), mutedC).
					Style(s.Grow(1), s.MinWidth(0), s.PaddingLeft(10+ch(app)))
				for _, label := range labels {
					quotaCell(app, label, averageWindow(rows, label, show))
				}
			})
		}
		ui.Column().Children(func() {
			for _, idx := range shown {
				if len(rows) == 1 {
					quotaWindows(app, rows[idx], false)
					continue
				}
				accountRow(app, m, g, rows[idx], idx == lead, labels, masked)
			}
		})
		if len(live) > foldOver {
			label := i18nP("usage.accountsFewer")
			if !moreOpen {
				label = fill("usage.accountsMore", "count", strconv.Itoa(len(live)-foldTo))
			}
			kit.Link(app, "usage-more-accounts:"+g.Vendor, kit.Fixed(label), func() { m.ToggleFold(moreKey) })
		}
		if len(spent) > 0 && len(rows) > 1 {
			key := "usage.atFull"
			if spentOpen {
				key = "usage.atFullHide"
			}
			label := fill(key, "count", strconv.Itoa(len(spent)))
			kit.Link(app, "usage-spent:"+g.Vendor, kit.Fixed(label), func() { m.ToggleFold(spentKey) })
		}
	})
}

// accountRow is one of several accounts; the one in use starts open.
func accountRow(app *state.App, m *Model, g GroupView, r AccountView, lead bool, labels []string, masked bool) {
	kind := "acct"
	if lead {
		kind = "leadflip"
	}
	foldKey := "quota:" + kind + ":" + g.Vendor + ":" + r.ID
	open := m.Fold(foldKey) != lead
	box := ui.Column()
	if r.Worst >= 100 {
		box.Style(s.Opacity(0.55))
	}
	box.Children(func() {
		pressable(app, "usage-acct:"+g.Vendor+":"+r.ID, accountName(r, masked), func() { m.ToggleFold(foldKey) }, func() {
			ui.Row().Style(s.Wrap(true), s.GapX(2*ch(app)), s.Align(s.Center)).Children(func() {
				ui.Row().Style(s.Grow(1), s.MinWidth(20*ch(app)), s.Gap(ch(app)), s.Align(s.Center)).Children(func() {
					chevron(app, open)
					color := mutedC
					if lead {
						color = inkC
					}
					account := text(app, accountName(r, false), color).Style(s.MinWidth(0), s.Shrink(1))
					if masked && r.Label != "" {
						account.Style(s.Blur(5), s.Opacity(0.85))
					}
					if r.Active {
						text(app, i18nP("usage.inUse"), successC)
					}
					if !open {
						if tight := tightWindow(r, labels); tight != nil {
							parts := strings.Split(tight.Label, " · ")
							toneText(app, parts[len(parts)-1]+" "+tight.PercentText, tight.Tone)
						}
					}
					if tags := accountTags(r, g.Via == "magpie"); tags != "" {
						text(app, tags, subtleC).Style(s.MinWidth(0), s.Shrink(1))
					}
				})
				if !open {
					ui.Row().Style(s.Gap(2 * ch(app))).Children(func() {
						seen := false
						for _, label := range labels {
							view := findWindow(r, label)
							if view == nil && !seen {
								continue
							}
							seen = true
							quotaCell(app, label, view)
						}
					})
				}
			})
		})
		if open {
			quotaWindows(app, r, true)
		}
	})
}

// quotaCell holds its column even with nothing to show.
func quotaCell(app *state.App, label string, view *WindowView) {
	ui.Row().Style(s.Width(15*ch(app)), s.Gap(ch(app)), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		if view == nil {
			return
		}
		text(app, label, subtleC).Style(s.Width(3 * ch(app)))
		ui.Box().Style(s.Grow(1), s.MinWidth(3*ch(app))).Children(func() { usageTrack(app, *view) })
		toneText(app, view.PercentText, view.Tone).Style(s.Width(5*ch(app)), s.TextAlign(s.End))
	})
}

func quotaWindows(app *state.App, r AccountView, inset bool) {
	dated, labelWidth := false, 0
	for _, w := range r.Windows {
		dated = dated || w.ResetText != ""
		labelWidth = max(labelWidth, len([]rune(w.Label)))
	}
	now := float64(time.Now().UnixMilli())
	left := float32(0)
	if inset {
		left = 10 + ch(app)
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(0, ch(app), 8, ch(app)+left)).Children(func() {
		if r.Error != "" {
			paragraph(app, i18nP("usage.readFailedHint"), inkC).Tooltip(r.Error)
		}
		for _, win := range r.Windows {
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(2*ch(app)), s.Align(s.Center)).Children(func() {
				text(app, win.Label, inkC).Style(s.Width(float32(labelWidth) * ch(app)))
				ui.Box().Style(s.Grow(1), s.MinWidth(4*ch(app))).Children(func() { usageTrack(app, win) })
				toneText(app, win.PercentText, win.Tone).Style(s.Width(5*ch(app)), s.TextAlign(s.End))
				if !dated {
					return
				}
				reset := ""
				if win.ResetText != "" && win.ResetsAt != nil {
					at := strings.TrimLeftFunc(win.ResetText, func(r rune) bool { return r < '0' || r > '9' })
					reset = fill("usage.resets", "time", at, "until", untilText(*win.ResetsAt-now))
				}
				text(app, reset, subtleC).Style(s.MinWidth(16*ch(app)), s.TextAlign(s.End))
			})
			if win.Percent < 100 {
				if at, ok := runwayFull(win.Raw, now); ok {
					text(app, fill("usage.full", "time", paceText(at, now)), warningC).Style(s.TextAlign(s.End))
				}
			}
		}
	})
}
