package chat

import (
	"context"
	"fmt"
	"sort"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type gateAnswerReply struct {
	Delivered bool `json:"delivered"`
	Pending   bool `json:"pending"`
}

func gateGroupKey(g bridge.GateRow) string {
	if g.Group != "" {
		return g.Group
	}
	return g.ID
}

func gateCards(app *state.App) []bridge.GateRow {
	sel := app.Selected.Get()
	if sel == "" {
		return nil
	}
	gates := append([]bridge.GateRow(nil), app.Gates.Get()...)
	sort.SliceStable(gates, func(i, j int) bool {
		if gates[i].CreatedAt != gates[j].CreatedAt {
			return gates[i].CreatedAt < gates[j].CreatedAt
		}
		return gates[i].ID < gates[j].ID
	})
	seen := map[string]bool{}
	out := make([]bridge.GateRow, 0, len(gates))
	for _, g := range gates {
		if g.TaskID != sel || g.Status != "open" {
			continue
		}
		key := gateGroupKey(g)
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, g)
	}
	return out
}

func gateSkipIDs(app *state.App, taskID, group string) []string {
	gates := app.Gates.Get()
	ids := make([]string, 0, len(gates))
	for _, g := range gates {
		if g.TaskID != taskID || g.Status != "open" || g.Held || gateGroupKey(g) != group {
			continue
		}
		ids = append(ids, g.ID)
	}
	return ids
}

func gateAsks(app *state.App, m *Model) {
	ui.Show(func() bool {
		return len(gateCards(app)) > 0 || m.GateErr.Get() != "" || m.GateNotice.Get() != ""
	}, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Gap(8), s.PaddingBottom(8), s.Align(s.Center),
		).Children(func() {
			ui.For(func() []bridge.GateRow {
				return gateCards(app)
			}, func(g bridge.GateRow) string {
				return g.ID
			}, func(g bridge.GateRow) {
				gateCard(app, m, g)
			})
			ui.Show(func() bool { return m.GateErr.Get() != "" }, func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
					ui.Text(func() string { return m.GateErr.Get() }).Style(
						s.FontSize(12), s.Padding(0, 4),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }),
					)
				})
			}, func() {})
			ui.Show(func() bool { return m.GateNotice.Get() != "" }, func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
					ui.Text(func() string { return m.GateNotice.Get() }).Style(
						s.FontSize(12), s.Padding(0, 4),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
				})
			}, func() {})
		})
	}, func() {})
}

func gateCard(app *state.App, m *Model, gate bridge.GateRow) {
	pending := func() bool { return m.GatePending.Get() != "" }
	ui.Column().Key("chat-gate:"+gate.ID).Style(
		s.Width(s.Fill), s.MaxWidth(784), s.Padding(16), s.Gap(8),
		s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			return p.Warning.Mix(p.Line, 0.6)
		}),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Text(gate.Question).Style(
				s.FontSize(14), s.FontWeight(s.Semibold), s.LineHeight(1.4),
				s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if !gate.Held {
				hovered := ui.NewSignal(false)
				group := gateGroupKey(gate)
				ui.Button("").Key("chat-gate-skip:"+gate.ID).
					Label(func() string { return i18n.T("chat.gateSkip") }).
					Tooltip(func() string { return i18n.T("chat.gateSkip") }).
					Disabled(func() bool { return pending() }).
					OnHover(hovered.Set).
					OnClick(func() { m.SkipGateGroup(gate.ID, gate.TaskID, group) }).
					Style(s.Width(28), s.Height(28), s.Padding(0), s.Radius(999), s.NoShrink(true),
						s.Background(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					).Children(func() {
					icons.Icon("close").Style(
						s.Width(14), s.Height(14),
						s.TextColor(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
		if gate.Context != "" {
			ui.Text(gate.Context).Style(
				s.FontSize(12), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(2)).Children(func() {
			for _, option := range gate.Options {
				opt := option
				text, best := askOptionLabel(opt.Label)
				if gate.Recommended != "" && opt.Key == gate.Recommended {
					best = true
				}
				chosen := func() bool {
					return m.GatePending.Get() == gate.ID && m.GatePicked.Get() == opt.Key
				}
				hovered := ui.NewSignal(false)
				weight := s.Regular
				if best {
					weight = s.Semibold
				}
				ui.Button("").Key("chat-gate-option:"+gate.ID+":"+opt.Key).
					Label(text).
					Disabled(pending).
					OnHover(hovered.Set).
					OnClick(func() { m.AnswerGate(gate.ID, opt.Key) }).
					Style(
						s.Width(s.Fill), s.MinHeight(36), s.Padding(10, 12), s.Radius(8), s.Gap(8),
						s.Align(s.Start),
						s.Background(func() s.Color {
							p := app.Palette.Get()
							if chosen() {
								return p.AccentSoft
							}
							if hovered.Get() {
								return p.Inset.Mix(p.Ink, 0.07)
							}
							return p.Inset
						}),
					).Children(func() {
					ui.Row().Style(
						s.Width(14), s.Height(20), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
					).Children(func() {
						ui.Show(chosen, func() {
							icons.Icon("check").Style(
								s.Width(14), s.Height(14),
								s.TextColor(func() s.Color { return app.Palette.Get().Success }),
							)
						}, func() {
							if best {
								icons.Icon("star").Style(
									s.Width(14), s.Height(14),
									s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
								)
								return
							}
							ui.Box().Style(
								s.Width(4), s.Height(4), s.Radius(999),
								s.Background(func() s.Color { return app.Palette.Get().LineActive }),
							)
						})
					})
					ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2), s.Align(s.Start)).Children(func() {
						ui.Text(text).Style(
							s.FontSize(14), s.FontWeight(weight), s.LineHeight(1.4),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						if opt.Detail != "" {
							ui.Text(opt.Detail).Style(
								s.FontSize(12), s.LineHeight(1.4),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						}
					})
					ui.Show(func() bool { return !chosen() }, func() {
						ui.Box().Style(
							s.Width(14), s.Height(20), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
						).Children(func() {
							icons.Icon("chevron-right").Style(
								s.Width(14), s.Height(14),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						})
					}, func() {})
				})
			}
		})
	})
}

func (m *Model) AnswerGate(gateID, option string) {
	if gateID == "" || option == "" || m.GatePending.Get() != "" {
		return
	}
	m.GatePending.Set(gateID)
	m.GatePicked.Set(option)
	m.GateErr.Set("")
	m.GateNotice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply gateAnswerReply
		err := m.do(ctx, "gate.answer", map[string]any{
			"gateId": gateID, "option": option, "background": true,
		}, &reply)
		m.dispatch(func() {
			m.GatePending.Set("")
			m.GatePicked.Set("")
			if err != nil {
				m.GateErr.Set(fmt.Sprintf(i18n.T("chat.gateFailed"), errorText(err)))
				return
			}
			if !reply.Delivered && !reply.Pending {
				m.GateNotice.Set(i18n.T("chat.gateKept"))
			}
		})
	}()
}

func (m *Model) SkipGateGroup(gateID, taskID, group string) {
	if gateID == "" || m.GatePending.Get() != "" {
		return
	}
	ids := gateSkipIDs(m.app, taskID, group)
	if len(ids) == 0 {
		return
	}
	m.GatePending.Set(gateID)
	m.GatePicked.Set("")
	m.GateErr.Set("")
	m.GateNotice.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
		m.dispatch(func() {
			m.GatePending.Set("")
			if err != nil {
				m.GateErr.Set(fmt.Sprintf(i18n.T("chat.gateFailed"), errorText(err)))
				return
			}
			m.GateNotice.Set("")
		})
	}()
}
