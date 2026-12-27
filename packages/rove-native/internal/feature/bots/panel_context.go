package bots

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type pnMeterItem struct {
	Name   string  `json:"name"`
	Tokens float64 `json:"tokens"`
}

type pnMeterRow struct {
	Key       string        `json:"key"`
	Tokens    float64       `json:"tokens"`
	Share     *float64      `json:"share"`
	Label     string        `json:"label"`
	Items     []pnMeterItem `json:"items"`
	ItemCount int           `json:"itemCount"`
	Deferred  bool          `json:"deferred"`
}

type pnMeter struct {
	Percent     *float64     `json:"percent"`
	Used        float64      `json:"used"`
	Window      *float64     `json:"window"`
	Rows        []pnMeterRow `json:"rows"`
	Approximate bool         `json:"approximate"`
	Estimated   bool         `json:"estimated"`
}

func (m *pnMeter) detailed() bool {
	if m == nil {
		return false
	}
	n := 0
	for _, r := range m.Rows {
		if r.Share != nil {
			n++
		}
	}
	return n > 1
}

func pnLoses(next, kept *pnMeter) bool {
	return !next.detailed() && kept.detailed() && !(next != nil && next.Estimated)
}

func (p *panelState) loadContext(id string) {
	b := p.bot(id)
	b.meterRun++
	run := b.meterRun
	tab := p.engineTab(id)
	b.meterOK = false
	p.bump()
	go func() {
		defer p.m.post(func() {
			if b.meterRun == run {
				b.meterOK, b.probing = true, false
				p.bump()
			}
		})
		for ask := 0; ask <= 21; ask++ {
			args := map[string]any{"taskId": id, "tabId": tab, "probe": ask > 0}
			if ask > 0 {
				args["background"] = true
			}
			if ask > 1 {
				time.Sleep(2 * time.Second)
			}
			var reply struct {
				Meter   *pnMeter `json:"meter"`
				Probing bool     `json:"probing"`
			}
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			err := p.m.do(ctx, "context.usage", args, &reply)
			cancel()
			if err != nil {
				return
			}
			done := make(chan bool, 1)
			p.m.post(func() {
				live := b.meterRun == run
				if live && !pnLoses(reply.Meter, b.meter) {
					b.meter = reply.Meter
					b.probing = reply.Probing
					p.bump()
				}
				done <- live
			})
			select {
			case live := <-done:
				if !live || ask > 0 && !reply.Probing {
					return
				}
			case <-time.After(5 * time.Second):
				return
			}
		}
	}()
}

func pnTokens(n float64) string { return kit.Tokens(n) }

func pnPercent(n float64) string {
	switch {
	case n > 0 && n < 0.1:
		return "<0.1%"
	case n < 10:
		return strings.TrimSuffix(fmt.Sprintf("%.1f", n), ".0") + "%"
	}
	return fmt.Sprintf("%.0f%%", math.Round(n))
}

var pnRowColors = map[string]func(theme.Palette) s.Color{
	"system": func(p theme.Palette) s.Color { return p.Info }, "system_prompt": func(p theme.Palette) s.Color { return p.Info },
	"system_tools": pnSuccess, "mcp_tools": pnWarning, "mcp_instructions": pnWarning, "custom_agents": pnInk,
	"memory_files": func(p theme.Palette) s.Color { return p.Merged }, "skills": pnMuted, "messages": pnAccent, "used": pnAccent,
}

var pnSpare = []func(theme.Palette) s.Color{func(p theme.Palette) s.Color { return p.Info }, pnSuccess, pnWarning, func(p theme.Palette) s.Color { return p.Merged }}

func pnRowColor(meter *pnMeter, row pnMeterRow) func(theme.Palette) s.Color {
	if row.Share == nil {
		return func(p theme.Palette) s.Color { return p.LineActive }
	}
	if c, ok := pnRowColors[row.Key]; ok {
		return c
	}
	i := 0
	for _, r := range meter.Rows {
		if r.Key == row.Key {
			break
		}
		if r.Share != nil {
			i++
		}
	}
	return pnSpare[i%len(pnSpare)]
}

func pnRowLabel(row pnMeterRow) string {
	key := "botpanel.part." + row.Key
	if t := i18n.T(key); t != key {
		return t
	}
	if row.Label != "" {
		return row.Label
	}
	return row.Key
}

func pnContextSection(app *state.App, p *panelState, id string) {
	sz := kit.Type(app)
	b := p.bot(id)
	ui.DynamicOn(func() string {
		return p.key(b.meter, b.meterOK, b.probing, b.ctxOpen.Get())
	}, func(string) {
		meter := b.meter
		if meter == nil && b.meterOK {
			return
		}
		pnSection(app, i18n.T("botpanel.quota"), 0, func() {
			if meter == nil {
				pnBars(app, 1, 24)
				return
			}
			used := pnTokens(meter.Used)
			if meter.Approximate {
				used = "~" + used
			}
			summary := fmt.Sprintf(i18n.T("botpanel.used"), used)
			if meter.Percent != nil {
				summary = fmt.Sprintf(i18n.T("botpanel.used"), pnPercent(*meter.Percent))
			}
			open := b.ctxOpen.Peek()
			ui.Column().Style(s.Width(s.Fill), pnDim(!b.meterOK)).Children(func() {
				pnRowButton(app, "botpanel-context", summary, func() { b.ctxOpen.Set(!b.ctxOpen.Peek()) }, []s.Attr{s.Width(s.Fill)}, func(*ui.Signal[bool]) {
					icon := "chevron-right"
					if open {
						icon = "chevron-down"
					}
					ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						icons.Icon(icon).Style(s.Width(12), s.Height(12), s.TextColor(pnColor(app, pnSubtle)))
					})
					pnText(app, summary, sz.Meta, pnInk, s.NoShrink(true))
					pnContextBar(app, meter)
				})
				if open {
					pnContextRows(app, p, id, meter)
				}
			})
		})
	})
}

func pnContextBar(app *state.App, meter *pnMeter) {
	ui.Row().Style(s.Grow(1), s.Height(10), s.Gap(2), s.Radius(5), s.Overflow(s.Clip), s.Background(pnColor(app, func(p theme.Palette) s.Color { return p.Inset }))).Children(func() {
		for _, row := range meter.Rows {
			if row.Share == nil {
				continue
			}
			ui.Box().Style(s.Height(10), s.MinWidth(2), s.Width(s.Percent(float32(*row.Share))), s.Background(pnColor(app, pnRowColor(meter, row))))
		}
	})
}

func pnContextRows(app *state.App, p *panelState, id string, meter *pnMeter) {
	sz := kit.Type(app)
	engine := ""
	if t, ok := p.botTask(id); ok && t.Engine != nil {
		engine = t.Engine.Name
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Padding(4, 8, 0, 8)).Children(func() {
		if meter.Window != nil {
			used := pnTokens(meter.Used)
			if meter.Approximate {
				used = "~" + used
			}
			pnText(app, used+" / "+pnTokens(*meter.Window), sz.Meta, pnMuted)
		}
		shared := 0
		for _, row := range meter.Rows {
			if row.Share != nil {
				shared++
			}
		}
		for i, row := range meter.Rows {
			label := pnRowLabel(row)
			opens := row.Share == nil
			if row.Deferred {
				opens = i == 0 || !meter.Rows[i-1].Deferred
			}
			if opens && i > 0 {
				ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Margin(3, 0), s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.Line })))
			}
			value := pnTokens(row.Tokens)
			if meter.Estimated && row.Key != "free" {
				value = "~" + value
			}
			share := ""
			if row.Deferred {
				share = "—"
			} else if shared > 0 {
				whole := meter.Used
				if meter.Window != nil {
					whole = *meter.Window
				}
				if whole > 0 {
					share = pnPercent(row.Tokens / whole * 100)
				}
			}
			ui.Row().Style(s.Width(s.Fill), s.Height(26), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Box().Style(s.Width(9), s.Height(9), s.Radius(2), s.NoShrink(true), s.Background(pnColor(app, pnRowColor(meter, row))))
				pnLine(app, label, sz.Body, pnInk, s.Grow(1)).Tooltip(label)
				pnText(app, value, sz.Meta, pnInk, s.NoShrink(true))
				pnText(app, share, sz.Meta, pnSubtle, s.Width(44), s.NoShrink(true), s.TextAlign(s.End))
			})
			for _, item := range row.Items {
				pnContextItem(app, item.Name, item.Tokens, meter.Estimated)
			}
			if more := row.ItemCount - len(row.Items); len(row.Items) > 0 && more > 0 {
				listed := 0.0
				for _, item := range row.Items {
					listed += item.Tokens
				}
				pnContextItem(app, fmt.Sprintf(i18n.T("botpanel.ctxMore"), more), row.Tokens-listed, meter.Estimated)
			}
		}
		if meter.detailed() {
			key := "botpanel.reported"
			if meter.Estimated {
				key = "botpanel.estimated"
			}
			pnText(app, fmt.Sprintf(i18n.T(key), engine), sz.Meta, pnSubtle, s.Wrap(true))
		}
		if b := p.bot(id); b.probing && shared < 2 {
			pnText(app, i18n.T("botpanel.probing"), sz.Meta, pnSubtle)
		}
	})
}

func pnContextItem(app *state.App, name string, tokens float64, about bool) {
	sz := kit.Type(app)
	value := pnTokens(math.Max(0, tokens))
	if about {
		value = "~" + value
	}
	ui.Row().Style(s.Width(s.Fill), s.Height(22), s.Gap(8), s.Align(s.Center), s.PaddingLeft(17)).Tooltip(name).Children(func() {
		pnLine(app, name, sz.Mono, pnSubtle, s.Grow(1), s.Font(theme.MonoFont))
		pnText(app, value, sz.Meta, pnMuted, s.NoShrink(true))
		ui.Box().Style(s.Width(44), s.NoShrink(true))
	})
}
