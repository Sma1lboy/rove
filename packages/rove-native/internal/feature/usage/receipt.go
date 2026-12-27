package usage

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

func receiptSection(app *state.App, m *Model) {
	loaded := m.ReceiptLoaded.Get()
	errText := m.ReceiptErr.Get()
	stale := m.ReceiptStale.Get()
	data := m.Receipt.Get()
	if !loaded {
		pendingRows(app, 12)
		return
	}
	if errText != "" && !stale {
		sectionError(app, errText, "usage-retry-turns", m.loadReceipt)
		ruleLine(app)
		sessionsSection(app, m)
		ruleLine(app)
		outcomesSection(app, m)
		quotaWithRule(app, m)
		return
	}
	summary := receiptSummary(data)
	staleBlock(m, stale, func() {
		if errText != "" {
			sectionError(app, errText, "usage-retry-turns", m.loadReceipt)
		}
		receiptTop(app, data, summary)
		ruleLine(app)
		if summary.Total.Turns == 0 {
			paragraph(app, i18nP("usage.empty"), mutedC)
			ruleLine(app)
			sessionsSection(app, m)
			ruleLine(app)
			outcomesSection(app, m)
			quotaWithRule(app, m)
		} else {
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(8*ch(app)), s.GapY(16), s.Align(s.Start)).Children(func() {
				receiptTotal(app, summary)
				ui.Column().Style(s.Grow(1), s.MinWidth(36*ch(app))).Children(func() {
					perDayChart(app, m, summary)
				})
			})
			note(app, fill("usage.turnScope", "days", strconv.Itoa(receiptDays), "count", strconv.Itoa(receiptTurns)))
			ruleLine(app)
			sessionsSection(app, m)
			ruleLine(app)
			byModelSection(app, m, data)
			ruleLine(app)
			outcomesSection(app, m)
			quotaWithRule(app, m)
		}
		ruleLine(app)
		receiptFoot(app, m, data)
	})
}

func roveMark(app *state.App) {
	// The web's line box is 4px taller than its text: the glyph sits on the baseline.
	ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Padding(0, 0, 4, 0)).Children(func() {
		ui.Box().Style(
			s.Width(20), s.Height(20), s.Radius(4.5), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
			s.Background(s.RGB(0x0E, 0x11, 0x16)),
		).Children(func() {
			ui.Icon(roveGlyph).Style(s.Width(20), s.Height(20), s.TextColor(s.RGB(0xF4, 0xF1, 0xEA)))
		})
		ui.Text("rove").Style(s.FontSize(kit.Type(app).Title), s.FontWeight(s.Bold), s.TextColor(tint(app, inkC)))
	})
}

func receiptTop(app *state.App, data ReceiptData, summary receiptTotals) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(4*ch(app)), s.GapY(8), s.Justify(s.SpaceBetween), s.Align(s.End)).Children(func() {
		ui.Column().Children(func() {
			roveMark(app)
			ui.Row().Style(s.Gap(ch(app))).Children(func() {
				heading(app, i18nP("usage.receipt")).Style(s.TextColor(tint(app, inkC)))
				if len(data.Days) > 0 {
					text(app, shortDay(data.Days[0].Day)+" → "+shortDay(data.Days[len(data.Days)-1].Day), mutedC)
				}
			})
		})
		if summary.Total.Turns > 0 {
			barcode(app, summary.Total)
		}
	})
}

func receiptTotal(app *state.App, summary receiptTotals) {
	ui.Column().Children(func() {
		heading(app, i18nP("usage.total")).Style(s.Margin(0, 0, 8, 0))
		ui.Text(kit.Tokens(summary.Total.Tokens)).Style(
			s.FontSize(func() float32 { return kit.Type(app).Meta() + 44 }), s.FontWeight(s.Bold), s.LineHeight(1),
			s.LetterSpacing(-1.7), s.SingleLine(true), s.TextColor(tint(app, inkC)),
		)
		turnKey := "usage.turns"
		if summary.Total.Turns == 1 {
			turnKey = "usage.turnsOne"
		}
		meta := fill(turnKey, "count", strconv.Itoa(summary.Total.Turns)) + " · " +
			kit.Duration(summary.Total.Ms) + " · " + sumUsd(summary.Total.Usd, float64(summary.Total.Unpriced))
		text(app, meta, mutedC).Style(s.Margin(8, 0, 0, 0))
	})
}

// barcode draws the totals' digits as stripes, as the web does.
func barcode(app *state.App, total ReceiptSum) {
	digits := []rune(strings.Repeat(fmt.Sprintf("%.0f%d%.0f", total.Tokens, total.Turns, total.Ms), 4))
	digits = digits[:min(len(digits), 36)]
	stripe := func(ch rune) (w, gap float32) {
		d := max(int(ch-'0'), 0)
		return 1 + float32(d%3), 1 + float32(d%2)
	}
	width := float32(0)
	for _, r := range digits {
		w, gap := stripe(r)
		width += w + gap
	}
	ui.Box().Style(s.Width(width), s.Height(36), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
		ink := app.Palette.Peek().Ink
		x := r.X
		for _, digit := range digits {
			w, gap := stripe(digit)
			p.Fill(ui.Rect{X: x, Y: r.Y, W: w, H: r.H}, ink, 0)
			x += w + gap
		}
	})
}

func perDayChart(app *state.App, m *Model, summary receiptTotals) {
	headRow(app, i18nP("usage.perDay"), func() {
		if len(summary.Shown) <= 1 {
			return
		}
		ui.Row().Style(s.Wrap(true), s.GapX(2*ch(app))).Children(func() {
			for i, engine := range summary.Shown {
				legendItem(app, i, m.EngineName(engine))
			}
		})
	})
	cell := func(width float32, value string, color func() s.Color) {
		ui.Text(value).Style(s.Width(width*ch(app)), s.TextAlign(s.End), s.SingleLine(true), s.TextColor(color))
	}
	for _, day := range summary.Days {
		label := shortDay(day.Day)
		if day.Partial {
			label += "~"
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(2*ch(app)), s.Align(s.Center), s.Padding(2, 0)).Children(func() {
			text(app, label, mutedC).Style(s.Width(6 * ch(app)))
			ui.Row().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
				if day.Tokens <= 0 || summary.Peak <= 0 {
					return
				}
				parts := make([]barPart, 0, len(summary.Shown))
				for i, engine := range summary.Shown {
					parts = append(parts, barPart{tone: i, size: day.ByEngine[engine]})
				}
				stackBar(app, float32(day.Tokens/summary.Peak*100), parts)
			})
			tokens, turns, spent := "", "", ""
			if day.Turns > 0 {
				tokens, turns, spent = kit.Tokens(day.Tokens), strconv.Itoa(day.Turns)+"t", kit.Duration(day.Ms)
			}
			cell(5, tokens, tint(app, inkC))
			cell(5, turns, tint(app, subtleC))
			cell(8, spent, tint(app, subtleC))
		})
	}
}

func byModelSection(app *state.App, m *Model, data ReceiptData) {
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		headRow(app, fill("usage.byModel", "days", strconv.Itoa(receiptDays)), func() { columnHead(app, "usage.tokensHead") })
		columns(app, 34, 6, 20, func() {
			for _, row := range data.Models {
				ui.Column().Style(s.Padding(2, 0)).Children(func() {
					leader(app, func() {
						text(app, row.Model, inkC).Style(s.MinWidth(0), s.Shrink(1))
					}, func() {
						text(app, kit.Tokens(row.Tokens), inkC)
						usdColumn(app, sumUsd(row.Usd, float64(row.Unpriced)))
					})
					sub := []string{}
					if row.Engine != "" {
						sub = append(sub, m.EngineName(row.Engine))
					}
					sub = append(sub, strconv.Itoa(row.Turns)+"t", kit.Duration(row.Ms))
					text(app, strings.Join(sub, " · "), subtleC).Style(s.PaddingLeft(2 * ch(app)))
				})
			}
		})
	})
}

// columnHead labels the two figures at the right of the lines under it.
func columnHead(app *state.App, key string) {
	ui.Row().Children(func() {
		text(app, i18nP(key), mutedC)
		usdColumn(app, i18nP("usage.usdHead"))
	})
}

func outcomesSection(app *state.App, m *Model) {
	errText := m.OutcomesErr.Get()
	stale := m.OutcomesStale.Get()
	out := m.Outcomes.Get()
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		headRow(app, i18nP("usage.outcomes.title"), nil)
		if out == nil {
			if errText != "" {
				sectionError(app, errText, "usage-retry-outcomes", m.loadOutcomes)
			} else {
				pendingRows(app, 2)
			}
			return
		}
		if out.Merged+out.Closed+out.Abandoned == 0 {
			paragraph(app, i18nP("usage.outcomes.empty"), mutedC)
			return
		}
		usdValue := "—"
		if out.CostPerMerged.Usd != nil {
			usdValue = usdText(*out.CostPerMerged.Usd)
		}
		tauValue := "—"
		if out.CostPerMerged.Tau != nil {
			tauValue = kit.Tokens(*out.CostPerMerged.Tau)
		}
		staleBlock(m, stale, func() {
			figures(app, []figureSpec{
				{Value: usdValue, Label: i18nP("usage.outcomes.usd")},
				{Value: tauValue, Label: i18nP("usage.outcomes.tau")},
				{Value: strconv.Itoa(out.Merged), Label: i18nP("usage.outcomes.merged")},
				{Value: strconv.Itoa(out.Closed), Label: i18nP("usage.outcomes.closed")},
				{Value: strconv.Itoa(out.Abandoned), Label: i18nP("usage.outcomes.abandoned")},
			})
			scope := i18nP("usage.outcomes.scope")
			if out.Unpriced > 0 {
				scope += " " + fill("usage.outcomes.unpriced", "count", strconv.Itoa(out.Unpriced))
			}
			note(app, scope)
		})
	})
}

func receiptFoot(app *state.App, m *Model, data ReceiptData) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(4*ch(app)), s.GapY(4), s.Align(s.Center)).Children(func() {
		if data.Cutoff != nil {
			paragraph(app, fill("usage.cutoff", "count", strconv.Itoa(data.Cutoff.Count), "day", shortDay(data.Cutoff.Day)), subtleC)
		}
		known := map[string]bool{}
		for _, r := range data.Readers {
			known[r] = true
		}
		seen := map[string]bool{}
		var uncounted []string
		for _, t := range m.app.Tasks.Get() {
			if t.Engine == nil || t.Engine.ID == "" {
				continue
			}
			id := t.Engine.ID
			if !known[id] && !seen[id] {
				seen[id] = true
				uncounted = append(uncounted, m.EngineName(id))
			}
		}
		if len(uncounted) > 0 {
			paragraph(app, fill("usage.noReader", "engines", strings.Join(uncounted, ", ")), subtleC)
		}
		ui.Box().Style(s.Grow(1))
		heading(app, i18nP("usage.thanks")).Style(s.TextColor(tint(app, subtleC)))
	})
}
