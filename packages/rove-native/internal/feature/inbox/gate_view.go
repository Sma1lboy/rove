package inbox

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func gateSteps(app *state.App, m *Model, card Card, peek *Peek) {
	answered := m.Answered.Get()
	skipped := m.Skipped.Get()
	var gates []Gate
	for _, g := range peek.Gates {
		if answered[g.ID] || skipped[g.ID] {
			continue
		}
		gates = append(gates, g)
	}
	if len(gates) == 0 {
		answeredLabel := ""
		for _, g := range peek.Gates {
			if answered[g.ID] {
				if text := m.AnsweredText.Get()[g.ID]; text != "" {
					answeredLabel = text
				} else if chosen := m.Chosen.Get()[g.ID]; chosen != "" {
					answeredLabel = optionLabel(g, chosen)
				}
				break
			}
		}
		if answeredLabel != "" {
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				icons.Icon("check").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Success))
				ui.Text(fmt.Sprintf(i18n.T("inbox.gateAnswered"), answeredLabel)).Style(
					s.FontSize(13), s.TextColor(app.Palette.Get().Ink),
				)
			})
		}
		return
	}
	currentIdx := 0
	picked := m.GatePick.Get()
	if picked != "" {
		for i, g := range gates {
			if g.ID == picked {
				currentIdx = i
				break
			}
		}
	}
	if len(gates) > 1 {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true)).Children(func() {
			for i, g := range gates {
				idx := i
				gate := g
				on := idx == currentIdx
				label := fmt.Sprintf("%d", idx+1)
				hovered := ui.NewSignal(false)
				ui.Box().Style(
					s.MinWidth(26), s.Height(24), s.Padding(0, 8), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.BorderWidth(1), s.BorderColor(func() s.Color {
						if on {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Line
					}),
					s.Background(func() s.Color {
						if on {
							return app.Palette.Get().AccentSoft
						}
						if hovered.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Key("inbox-gate-step-" + gate.ID).Role(ui.RoleButton).Label(label).
					OnHover(hovered.Set).OnClick(func() { m.GatePick.Set(gate.ID) }).Children(func() {
					ui.Text(label).Style(
						s.FontSize(12),
						s.TextColor(func() s.Color {
							if on {
								return app.Palette.Get().Accent
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
	}
	gate := gates[currentIdx]
	gateCard(app, m, gate)
}

func optionLabel(gate Gate, key string) string {
	for _, o := range gate.Options {
		if o.Key == key {
			return o.Label
		}
	}
	return key
}

func gateCard(app *state.App, m *Model, gate Gate) {
	chosen := m.Chosen.Get()[gate.ID]
	answer := m.Answered.Get()[gate.ID]
	var skips []string
	for _, g := range m.cardGates(gate) {
		if !g.Held {
			skips = append(skips, g.ID)
		}
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Start)).Children(func() {
		ui.Text(gate.Question).Style(
			s.FontSize(14), s.LineHeight(1.45), s.Grow(1), s.Wrap(true),
			s.TextColor(app.Palette.Get().Ink),
		)
		if len(skips) > 0 && !answer {
			iconAction(app, "inbox-gate-skip:"+gate.ID, "close", i18n.T("inbox.skipQuestion"), false, func() {
				m.skipAsync(skips)
			})
		}
	})
	if gate.Context != "" {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Stretch)).Children(func() {
			ui.Box().Style(s.Width(2), s.Background(app.Palette.Get().Line))
			ui.Text(gate.Context).Style(
				s.FontSize(12), s.LineHeight(1.45), s.Padding(0, 0, 0, 8), s.Grow(1), s.Wrap(true),
				s.TextColor(app.Palette.Get().Muted),
			)
		})
	}
	if answer {
		return
	}
	if chosen != "" {
		label := optionLabel(gate, chosen)
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("check").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Success))
			ui.Text(fmt.Sprintf(i18n.T("inbox.gateAnswered"), label)).Style(
				s.FontSize(13), s.TextColor(app.Palette.Get().Ink),
			)
		})
		return
	}
	busyKey := "gate:" + gate.ID
	for _, opt := range gate.Options {
		option := opt
		selected := false
		best := option.Key == gate.Recommended
		hovered := ui.NewSignal(false)
		ui.Row().Style(
			s.Width(s.Fill), s.MinHeight(36), s.Padding(9, 12), s.Radius(8), s.Gap(8), s.Align(s.Start),
			s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				pal := app.Palette.Get()
				if selected {
					return pal.AccentSoft
				}
				if hovered.Get() {
					return pal.Hover
				}
				return pal.Inset
			}),
			s.Opacity(func() float32 {
				if m.Busy.Get()[busyKey] {
					return 0.6
				}
				return 1
			}),
		).Key("inbox-option-" + gate.ID + ":" + option.Key).Role(ui.RoleButton).Label(option.Label).
			OnHover(hovered.Set).OnClick(func() {
			if m.Busy.Peek()[busyKey] {
				return
			}
			m.answerGateAsync(gate, option.Key, "")
		}).Children(func() {
			ui.Box().Style(s.Width(16), s.Height(20), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				if best {
					ui.Text("★").Style(s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
				} else {
					ui.Box().Style(s.Width(5), s.Height(5), s.Radius(999), s.Background(func() s.Color { return app.Palette.Get().Subtle }))
				}
			})
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				weight := s.Medium
				if best {
					weight = s.Semibold
				}
				ui.Text(option.Label).Style(
					s.FontSize(13), s.FontWeight(weight), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if option.Detail != "" {
					ui.Text(option.Detail).Style(
						s.FontSize(12), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
			icons.Icon("chevron-right").Style(s.Width(14), s.Height(14), s.TextColor(app.Palette.Get().Subtle))
		})
	}
	replyField(app, m, gateDraftKey(gate.ID), busyKey, i18n.T("inbox.gateAnswerHint"), func(text string) {
		if text == "" {
			return
		}
		if m.Busy.Peek()[busyKey] {
			return
		}
		m.answerGateAsync(gate, "", text)
	})
}

func (m *Model) cardGates(current Gate) []Gate {
	for _, c := range m.VisibleCards() {
		for _, g := range c.GroupGates {
			if g.ID == current.ID {
				return c.GroupGates
			}
		}
	}
	return []Gate{current}
}

func owedView(app *state.App, m *Model, peek *Peek) {
	var gate *Gate
	for i := range peek.Gates {
		if peek.Gates[i].Status == "answered" {
			g := peek.Gates[i]
			gate = &g
			break
		}
	}
	if gate == nil {
		return
	}
	answer := ""
	if gate.Answer != nil {
		if gate.Answer.Option != "" {
			answer = optionLabel(*gate, gate.Answer.Option)
		} else {
			answer = gate.Answer.Text
		}
	}
	ui.Text(gate.Question).Style(
		s.FontSize(14), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Ink),
	)
	if gate.Context != "" {
		ui.Text(gate.Context).Style(
			s.FontSize(12), s.LineHeight(1.45), s.Wrap(true), s.TextColor(app.Palette.Get().Muted),
		)
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10, 12), s.Gap(6), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(app.Palette.Get().Line),
		s.Background(app.Palette.Get().Inset),
	).Children(func() {
		ui.Text(answer).Style(s.FontSize(13), s.Wrap(true), s.TextColor(app.Palette.Get().Ink))
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("alert-triangle").Style(s.Width(15), s.Height(15), s.TextColor(app.Palette.Get().Warning))
			msg := i18n.T("inbox.notArrived")
			if gate.Unsure {
				msg = i18n.T("inbox.unsure")
			}
			ui.Text(msg).Style(s.FontSize(12), s.Grow(1), s.TextColor(app.Palette.Get().Warning))
			linkButton(app, "inbox-resend:"+gate.ID, i18n.T("inbox.resend"), func() {
				m.resendAsync(gate.ID)
			}, nil)
		})
		if gate.Unsure {
			ui.Text(func() string { return i18n.T("inbox.mayRepeat") }).Style(
				s.FontSize(12), s.TextColor(app.Palette.Get().Muted),
			)
		}
	})
}
