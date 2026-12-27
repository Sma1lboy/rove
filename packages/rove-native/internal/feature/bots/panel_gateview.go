package bots

import (
	"fmt"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func pnNeeds(app *state.App, p *panelState, id string) {
	ui.DynamicOn(func() string {
		p.m.Payload.Get()
		_, w := p.workers(id, time.Now())
		parts := []any{w.needs}
		gates := p.botGates(id)
		g := &p.bot(id).gates
		for _, group := range p.gateGroups(id) {
			st := p.gateSteps(id, group, gates)
			parts = append(parts, st.steps, st.current.ID, st.done, st.sending, st.chosen, st.skips, g.picked[st.current.ID])
		}
		parts = append(parts, len(gates), g.editing, len(g.answered))
		return p.key(parts...)
	}, func(string) {
		_, w := p.workers(id, time.Now())
		gates := p.botGates(id)
		count := len(gates) + len(w.needs)
		var cards []pnSteps
		for _, group := range p.gateGroups(id) {
			if st := p.gateSteps(id, group, gates); !st.done {
				cards = append(cards, st)
			}
		}
		if count == 0 && len(cards) == 0 {
			return
		}
		pnSection(app, i18n.T("botpanel.needsYou"), count, func() {
			for _, st := range cards {
				pnGateCard(app, p, id, st)
			}
			for _, row := range w.needs {
				pnWorkerRow(app, row, false)
			}
		})
	})
}

func pnGateCard(app *state.App, p *panelState, id string, st pnSteps) {
	sz := kit.Type(app)
	gate := st.current
	g := &p.bot(id).gates
	card := ui.Column().Style(
		s.Width(s.Fill), s.Padding(16), s.Gap(8), s.Radius(10), s.BorderWidth(1),
		s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color { return pal.Warning.Mix(pal.Line, 0.6) })),
		s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.Surface })),
	).Key("botpanel-gate:" + st.group)
	card.OnKey(func(ev ui.KeyEvent) bool {
		if ev.Key != ui.KeyEscape || ev.Mods != 0 || len(st.skips) == 0 {
			return false
		}
		p.skipGates(st.skips)
		return true
	})
	card.Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(8)).Children(func() {
				if len(st.steps) > 1 {
					ui.Row().Style(s.Gap(4), s.Wrap(true)).Children(func() {
						for i, step := range st.steps {
							label := fmt.Sprint(i + 1)
							if _, ok := g.answered[step.ID]; ok {
								label = "✓ " + label
							}
							on := step.ID == gate.ID
							tab := ui.Box().Style(
								s.MinWidth(28), s.Height(24), s.Padding(0, 8), s.Radius(6), s.BorderWidth(1), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
								s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color {
									if on {
										return pal.LineActive
									}
									return pal.Line
								})),
								s.Background(pnColor(app, func(pal theme.Palette) s.Color {
									if on {
										return pal.Menu
									}
									return s.Transparent
								})),
							).Key("botpanel-gate-step:" + step.ID).Label(label)
							pnActivate(tab, func() { g.at[st.group] = step.ID; p.bump() })
							tab.Role(ui.RoleTab)
							tab.Children(func() { pnText(app, label, sz.Meta, pnInk) })
						}
					})
				}
				pnText(app, gate.Question, sz.Body, pnInk, s.Wrap(true))
			})
			if len(st.skips) > 0 {
				kit.IconButton(app, kit.IconButtonProps{Key: "botpanel-gate-skip:" + gate.ID, Icon: "close", Size: 24, IconSize: 12,
					Label: func() string { return i18n.T("botpanel.skip") }, OnClick: func() { p.skipGates(st.skips) }})
			}
		})
		if gate.Context != "" {
			pnText(app, pnContextText(gate.Context), sz.Meta, pnMuted, s.Wrap(true))
		}
		pnGateFace(app, p, id, st)
		pnGateChoices(app, p, id, st)
	})
}

func pnGateFace(app *state.App, p *panelState, id string, st pnSteps) {
	g := &p.bot(id).gates
	gate := st.current
	look, ok := g.picked[gate.ID]
	if !ok {
		if gate.Look == nil {
			return
		}
		look = *gate.Look
	}
	_, answered := g.answered[gate.ID]
	editing := g.editing == gate.ID && !st.sending && !answered
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
		avatar.View(avatar.Props{Look: look, Size: 56, Ring: app.Palette.Peek().Surface, Still: true})
		if !answered {
			pnLink(app, "botpanel-face:"+gate.ID, i18n.T("botpanel.faceEdit"), func() {
				if st.sending {
					return
				}
				if editing {
					g.editing = ""
				} else {
					g.editing = gate.ID
				}
				p.bump()
			}, "")
		}
	})
	if editing {
		avatar.LookPicker(app.Palette.Peek(), "", look, func(next avatar.Look) {
			g.picked[gate.ID] = next
			p.bump()
		})
	}
}

func pnGateChoices(app *state.App, p *panelState, id string, st pnSteps) {
	sz := kit.Type(app)
	g := &p.bot(id).gates
	gate := st.current
	if a, ok := g.answered[gate.ID]; ok && st.chosen == "" {
		text := a.text
		if a.option != "" {
			text = a.option
			for _, o := range gate.Options {
				if o.Key == a.option {
					text, _ = pnAskLabel(o.Label, false)
				}
			}
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center), s.PaddingTop(2)).Children(func() {
			icons.Icon("check").Style(s.Width(13), s.Height(13), s.NoShrink(true), s.TextColor(pnColor(app, pnSuccess)))
			pnText(app, fmt.Sprintf(i18n.T("botpanel.gateAnswered"), text), sz.Body, pnInk, s.Grow(1), s.Wrap(true))
		})
		return
	}
	busy := st.sending || st.chosen != ""
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(2)).Children(func() {
		for _, o := range gate.Options {
			text, best := pnAskLabel(o.Label, o.Key == gate.Recommended)
			picked := o.Key == st.chosen
			hover := ui.NewSignal(false)
			row := ui.Row().Style(
				s.Width(s.Fill), s.MinHeight(36), s.Padding(9, 12), s.Gap(8), s.Radius(6), s.Align(s.Start),
				s.Cursor(s.CursorPointer),
				s.Opacity(func() float32 {
					if busy && !picked {
						return 0.7
					}
					return 1
				}),
				s.Background(pnColor(app, func(pal theme.Palette) s.Color {
					switch {
					case picked:
						return pal.AccentSoft
					case hover.Get() && !busy:
						return pal.Hover
					}
					return pal.Inset
				})),
			).Key("botpanel-gate-option:" + gate.ID + ":" + o.Key).Label(o.Label).OnHover(hover.Set)
			if o.Detail != "" {
				row.Description(o.Detail)
			}
			pnActivate(row, func() {
				if !busy {
					p.answerGate(id, st, o.Key, "")
				}
			})
			row.Disabled(busy)
			row.Children(func() {
				ui.Box().Style(s.Width(14), s.Height(18), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					switch {
					case picked:
						icons.Icon("check").Style(s.Width(13), s.Height(13), s.TextColor(pnColor(app, pnSuccess)))
					case best:
						icons.Icon("star-filled").Style(s.Width(12), s.Height(12), s.TextColor(pnColor(app, pnAccent)))
					default:
						ui.Box().Style(s.Width(4), s.Height(4), s.Radius(2), s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.LineActive })))
					}
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
					weight := s.Regular
					if best {
						weight = s.Semibold
					}
					pnText(app, text, sz.Body, pnInk, s.FontWeight(weight), s.Wrap(true))
					if o.Detail != "" {
						pnText(app, o.Detail, sz.Meta, pnMuted, s.Wrap(true))
					}
				})
				if picked {
					pnText(app, i18n.T("botpanel.gateSelected"), sz.Meta, pnSuccess, s.NoShrink(true))
				} else {
					ui.Box().Style(s.NoShrink(true), s.AlignSelf(s.Center)).Children(func() {
						icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(pnColor(app, pnSubtle)))
					})
				}
			})
		}
	})
}
