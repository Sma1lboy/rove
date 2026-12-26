package chat

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"sort"
	"strings"
	"sync"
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

func gateErrorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	return err.Error()
}

type gateGroup struct {
	key   string
	gates []bridge.GateRow
}

type gateUI struct {
	pending       *ui.Signal[string]
	picked        *ui.Signal[string]
	err           *ui.Signal[string]
	notice        *ui.Signal[string]
	view          *ui.Signal[string]
	answered      *ui.Signal[map[string]string]
	skipped       *ui.Signal[map[string]bool]
	resendPending *ui.Signal[map[string]bool]
	drafts        sync.Map
}

type gateUIKey struct {
	m      *Model
	taskID string
}

var gateUIs sync.Map

func gateUiFor(m *Model, taskID string) *gateUI {
	key := gateUIKey{m: m, taskID: taskID}
	if v, ok := gateUIs.Load(key); ok {
		return v.(*gateUI)
	}
	st := &gateUI{
		pending:       ui.NewSignal(""),
		picked:        ui.NewSignal(""),
		err:           ui.NewSignal(""),
		notice:        ui.NewSignal(""),
		view:          ui.NewSignal(""),
		answered:      ui.NewSignalFunc(map[string]string(nil), maps.Equal),
		skipped:       ui.NewSignalFunc(map[string]bool(nil), maps.Equal),
		resendPending: ui.NewSignalFunc(map[string]bool(nil), maps.Equal),
	}
	actual, _ := gateUIs.LoadOrStore(key, st)
	return actual.(*gateUI)
}

func gateDraftFor(st *gateUI, gateID string) *ui.Signal[string] {
	if v, ok := st.drafts.Load(gateID); ok {
		return v.(*ui.Signal[string])
	}
	sig := ui.NewSignal("")
	actual, _ := st.drafts.LoadOrStore(gateID, sig)
	return actual.(*ui.Signal[string])
}

func gateGroupKey(g bridge.GateRow) string {
	if g.Group != "" {
		return g.Group
	}
	return g.ID
}

func gateSort(gates []bridge.GateRow) []bridge.GateRow {
	out := append([]bridge.GateRow(nil), gates...)
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt < out[j].CreatedAt
		}
		return out[i].ID < out[j].ID
	})
	return out
}

func taskGates(app *state.App, status string) []bridge.GateRow {
	sel := app.Selected.Get()
	if sel == "" {
		return nil
	}
	var out []bridge.GateRow
	for _, g := range app.Gates.Get() {
		if g.TaskID == sel && g.Status == status {
			out = append(out, g)
		}
	}
	return gateSort(out)
}

func gateGroups(app *state.App, st *gateUI) []gateGroup {
	skipped := st.skipped.Get()
	answered := st.answered.Get()
	byKey := map[string][]bridge.GateRow{}
	var order []string
	for _, g := range taskGates(app, "open") {
		if skipped[g.ID] {
			continue
		}
		key := gateGroupKey(g)
		if _, ok := byKey[key]; !ok {
			order = append(order, key)
		}
		byKey[key] = append(byKey[key], g)
	}
	out := make([]gateGroup, 0, len(order))
	for _, key := range order {
		gates := byKey[key]
		open := false
		for _, g := range gates {
			if _, done := answered[g.ID]; !done {
				open = true
				break
			}
		}
		if open {
			out = append(out, gateGroup{key: key, gates: gates})
		}
	}
	return out
}

func gateGroupByKey(app *state.App, st *gateUI, key string) gateGroup {
	for _, grp := range gateGroups(app, st) {
		if grp.key == key {
			return grp
		}
	}
	return gateGroup{key: key}
}

func gateCurrent(st *gateUI, grp gateGroup) bridge.GateRow {
	answered := st.answered.Get()
	if view := st.view.Get(); view != "" {
		for _, g := range grp.gates {
			if g.ID == view {
				return g
			}
		}
	}
	for _, g := range grp.gates {
		if _, done := answered[g.ID]; !done {
			return g
		}
	}
	return bridge.GateRow{}
}

func gateSkipIDs(app *state.App, st *gateUI, taskID, group string) []string {
	skipped := st.skipped.Get()
	answered := st.answered.Get()
	var ids []string
	for _, g := range app.Gates.Get() {
		if g.TaskID != taskID || g.Status != "open" || g.Held || gateGroupKey(g) != group {
			continue
		}
		if skipped[g.ID] {
			continue
		}
		if _, done := answered[g.ID]; done {
			continue
		}
		ids = append(ids, g.ID)
	}
	return ids
}

func gatePickedText(gate bridge.GateRow) string {
	if gate.Answer == nil {
		return ""
	}
	if gate.Answer.Option == "" {
		return gate.Answer.Text
	}
	for _, o := range gate.Options {
		if o.Key == gate.Answer.Option {
			text, _ := askOptionLabel(o.Label)
			return text
		}
	}
	return gate.Answer.Option
}

func gateAsks(app *state.App, m *Model) {
	ui.DynamicOn(app.Selected.Get, func(taskID string) {
		st := gateUiFor(m, taskID)
		ui.Show(func() bool {
			return len(gateGroups(app, st)) > 0 || len(taskGates(app, "answered")) > 0 || st.err.Get() != "" || st.notice.Get() != ""
		}, func() {
			ui.Column().Style(
				s.Width(s.Fill), s.Gap(8), s.PaddingBottom(8), s.Align(s.Center),
			).Children(func() {
				ui.For(func() []bridge.GateRow {
					return taskGates(app, "answered")
				}, func(g bridge.GateRow) string {
					return "owed:" + g.ID
				}, func(g bridge.GateRow) {
					owedAnswerCard(app, m, st, g)
				})
				ui.For(func() []gateGroup {
					return gateGroups(app, st)
				}, func(g gateGroup) string {
					return g.key
				}, func(grp gateGroup) {
					gateGroupCard(app, m, st, grp)
				})
				gateMessages(app, st)
			})
		}, func() {})
	})
}

func gateMessages(app *state.App, st *gateUI) {
	ui.Show(func() bool { return st.err.Get() != "" }, func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
			ui.Text(func() string { return st.err.Get() }).Style(
				s.FontSize(12), s.Padding(0, 4),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		})
	}, func() {})
	ui.Show(func() bool { return st.notice.Get() != "" }, func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
			ui.Text(func() string { return st.notice.Get() }).Style(
				s.FontSize(12), s.Padding(0, 4),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
		})
	}, func() {})
}

func gateGroupCard(app *state.App, m *Model, st *gateUI, grp gateGroup) {
	ui.Column().Key("chat-gate:"+grp.key).Style(
		s.Width(s.Fill), s.MaxWidth(784), s.Padding(16), s.Gap(8),
		s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			return p.Warning.Mix(p.Line, 0.6)
		}),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		if len(grp.gates) > 1 {
			ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true)).Children(func() {
				for i, g := range grp.gates {
					idx := i
					gate := g
					tabLabel := func() string {
						if _, done := st.answered.Get()[gate.ID]; done {
							return fmt.Sprintf("✓ %d", idx+1)
						}
						return fmt.Sprintf("%d", idx+1)
					}
					ui.Button("").Key(fmt.Sprintf("chat-gate-step:%s:%d", grp.key, idx)).
						Label(tabLabel).
						Disabled(func() bool { return st.pending.Get() != "" }).
						OnClick(func() { st.view.Set(gate.ID) }).
						Style(s.MinWidth(28), s.Height(24), s.Padding(0, 8), s.Radius(6),
							s.BorderWidth(1),
							s.BorderColor(func() s.Color {
								if gateCurrent(st, gateGroupByKey(app, st, grp.key)).ID == gate.ID {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Line
							}),
							s.Background(func() s.Color {
								if gateCurrent(st, gateGroupByKey(app, st, grp.key)).ID == gate.ID {
									return app.Palette.Get().AccentSoft
								}
								return s.Transparent
							}),
						).Children(func() {
						ui.Text(tabLabel).Style(
							s.FontSize(12), s.FontWeight(s.Medium),
							s.TextColor(func() s.Color {
								if _, done := st.answered.Get()[gate.ID]; done {
									return app.Palette.Get().Success
								}
								return app.Palette.Get().Muted
							}),
						)
					})
				}
			})
		}
		for _, g := range grp.gates {
			gate := g
			ui.Show(func() bool {
				return gateCurrent(st, gateGroupByKey(app, st, grp.key)).ID == gate.ID
			}, func() {
				gateCard(app, m, st, gate, grp)
			}, func() {})
		}
	})
}

func gateCard(app *state.App, m *Model, st *gateUI, gate bridge.GateRow, grp gateGroup) {
	answered, wasAnswered := st.answered.Get()[gate.ID]
	pending := func() bool { return st.pending.Get() != "" }
	ui.Column().Key("chat-gate-card:"+gate.ID).Style(
		s.Width(s.Fill), s.Gap(8),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Text(gate.Question).Style(
				s.FontSize(14), s.FontWeight(s.Semibold), s.LineHeight(1.4),
				s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if len(gateSkipIDs(app, st, gate.TaskID, grp.key)) > 0 && !wasAnswered {
				hovered := ui.NewSignal(false)
				ui.Button("").Key("chat-gate-skip:"+gate.ID).
					Label(func() string { return i18n.T("chat.gateSkip") }).
					Tooltip(func() string { return i18n.T("chat.gateSkip") }).
					Disabled(pending).
					OnHover(hovered.Set).
					OnClick(func() { m.SkipGateGroup(gate.TaskID, gate.ID, grp.key) }).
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
		if wasAnswered {
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				icons.Icon("check").Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Success }),
				)
				ui.Text(fmt.Sprintf(i18n.T("chat.gateAnswered"), answered)).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			return
		}
		if len(gate.Options) > 0 {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(2)).Children(func() {
				for _, option := range gate.Options {
					opt := option
					text, best := askOptionLabel(opt.Label)
					if gate.Recommended != "" && opt.Key == gate.Recommended {
						best = true
					}
					chosen := func() bool {
						return st.pending.Get() == gate.ID && st.picked.Get() == opt.Key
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
						OnClick(func() { m.AnswerGate(gate.TaskID, gate.ID, opt.Key) }).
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
		}
		gateReplyField(app, m, st, gate)
	})
}

func gateReplyField(app *state.App, m *Model, st *gateUI, gate bridge.GateRow) {
	sig := gateDraftFor(st, gate.ID)
	placeholder := func() string { return i18n.T("chat.gateAnswerHint") }
	var ta *ui.TextAreaElement
	busy := func() bool { return st.pending.Get() != "" }
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
		ui.Box().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ta = ui.TextArea(sig)
			ta.Lines(1, 5).
				Placeholder(placeholder).
				OnTextKey(func(k ui.TextKey) bool {
					if ta != nil && ta.Valid() && ta.Composing() {
						return false
					}
					if k.Key == ui.KeyEnter && k.Mods == ui.Shift {
						if ta != nil && ta.Valid() {
							start, end := ta.TextSelection()
							ta.ReplaceText(start, end, "\n")
						}
						return true
					}
					if k.Key == ui.KeyEnter && k.Mods == 0 {
						if !busy() {
							m.AnswerGateText(gate.TaskID, gate.ID, strings.TrimSpace(sig.Peek()))
						}
						return true
					}
					return false
				}).
				Style(
					s.Grow(1), s.MinWidth(0), s.MinHeight(36), s.MaxHeight(120),
					s.Padding(8, 12), s.Radius(10), s.FontSize(13), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
				).Key("chat-gate-text:" + gate.ID).
				Label(placeholder)
		})
		send := func() {
			if busy() {
				return
			}
			text := strings.TrimSpace(sig.Peek())
			if text == "" {
				return
			}
			m.AnswerGateText(gate.TaskID, gate.ID, text)
		}
		hovered := ui.NewSignal(false)
		ui.Button("").Key("chat-gate-send:"+gate.ID).
			Label(func() string { return i18n.T("chat.gateSend") }).
			Tooltip(func() string { return i18n.T("chat.gateSend") }).
			Disabled(func() bool { return busy() || strings.TrimSpace(sig.Get()) == "" }).
			OnHover(hovered.Set).
			OnClick(send).
			Style(
				s.Width(32), s.Height(32), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
				s.NoShrink(true),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					if busy() || strings.TrimSpace(sig.Get()) == "" {
						return p.Inset
					}
					if hovered.Get() {
						return p.AccentHover
					}
					return p.Accent
				}),
				s.Opacity(func() float32 {
					if busy() {
						return 0.6
					}
					return 1
				}),
			).Children(func() {
			icons.Icon("send").Style(
				s.Width(15), s.Height(15),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if busy() || strings.TrimSpace(sig.Get()) == "" {
						return p.Subtle
					}
					return p.Paper
				}),
			)
		})
	})
}

func owedAnswerCard(app *state.App, m *Model, st *gateUI, gate bridge.GateRow) {
	resending := func() bool { return st.resendPending.Get()[gate.ID] }
	ui.Column().Key("chat-gate-owed:"+gate.ID).Style(
		s.Width(s.Fill), s.MaxWidth(784), s.Padding(12, 14), s.Gap(6),
		s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			return p.Warning.Mix(p.Line, 0.5)
		}),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		if text := gatePickedText(gate); text != "" {
			ui.Text(text).Style(
				s.FontSize(13), s.LineHeight(1.45), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("alert-triangle").Style(
				s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
			msg := func() string {
				if gate.Unsure {
					return i18n.T("chat.gateUnsure")
				}
				return i18n.T("chat.gateNotArrived")
			}
			ui.Text(msg).Style(
				s.FontSize(12), s.Grow(1),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
			hovered := ui.NewSignal(false)
			ui.Button("").Key("chat-gate-resend:"+gate.ID).
				Label(func() string { return i18n.T("chat.gateResend") }).
				Disabled(resending).
				OnHover(hovered.Set).
				OnClick(func() { m.ResendGate(gate.TaskID, gate.ID) }).
				Style(s.Height(24), s.Padding(0, 8), s.Radius(6), s.NoShrink(true),
					s.Background(func() s.Color {
						if hovered.Get() {
							return app.Palette.Get().Hover
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Text(func() string { return i18n.T("chat.gateResend") }).Style(
					s.FontSize(12), s.TextColor(func() s.Color {
						if resending() {
							return app.Palette.Get().Subtle
						}
						return app.Palette.Get().Ink
					}),
				)
			})
		})
		if gate.Unsure {
			ui.Text(func() string { return i18n.T("chat.gateMayRepeat") }).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}

func (m *Model) gateSetPending(st *gateUI, gateID, picked string) bool {
	if gateID == "" || st.pending.Get() != "" {
		return false
	}
	st.pending.Set(gateID)
	st.picked.Set(picked)
	st.err.Set("")
	st.notice.Set("")
	st.view.Set("")
	return true
}

func (m *Model) gateFinish(st *gateUI, gateID, text, option string, reply gateAnswerReply, err error) {
	st.pending.Set("")
	st.picked.Set("")
	if err != nil {
		st.err.Set(fmt.Sprintf(i18n.T("chat.gateFailed"), gateErrorText(err)))
		return
	}
	label := text
	if option != "" {
		for _, g := range m.app.Gates.Get() {
			if g.ID != gateID {
				continue
			}
			label = option
			for _, o := range g.Options {
				if o.Key == option {
					label, _ = askOptionLabel(o.Label)
					break
				}
			}
			break
		}
	}
	if label == "" {
		label = option
	}
	next := maps.Clone(st.answered.Get())
	if next == nil {
		next = map[string]string{}
	}
	next[gateID] = label
	st.answered.Set(next)
	if sig := gateDraftFor(st, gateID); sig != nil {
		sig.Set("")
	}
	if !reply.Delivered && !reply.Pending {
		st.notice.Set(i18n.T("chat.gateKept"))
	}
}

func (m *Model) AnswerGate(taskID, gateID, option string) {
	st := gateUiFor(m, taskID)
	if option == "" || !m.gateSetPending(st, gateID, option) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply gateAnswerReply
		err := m.do(ctx, "gate.answer", map[string]any{
			"gateId": gateID, "option": option, "background": true,
		}, &reply)
		m.dispatch(func() { m.gateFinish(st, gateID, "", option, reply, err) })
	}()
}

func (m *Model) AnswerGateText(taskID, gateID, text string) {
	if strings.TrimSpace(text) == "" {
		return
	}
	st := gateUiFor(m, taskID)
	if !m.gateSetPending(st, gateID, "") {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply gateAnswerReply
		err := m.do(ctx, "gate.answer", map[string]any{
			"gateId": gateID, "text": text, "background": true,
		}, &reply)
		m.dispatch(func() { m.gateFinish(st, gateID, text, "", reply, err) })
	}()
}

func (m *Model) SkipGateGroup(taskID, gateID, group string) {
	st := gateUiFor(m, taskID)
	if !m.gateSetPending(st, gateID, "") {
		return
	}
	ids := gateSkipIDs(m.app, st, taskID, group)
	if len(ids) == 0 {
		st.pending.Set("")
		return
	}
	hide := maps.Clone(st.skipped.Get())
	if hide == nil {
		hide = map[string]bool{}
	}
	for _, id := range ids {
		hide[id] = true
	}
	st.skipped.Set(hide)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
		m.dispatch(func() {
			st.pending.Set("")
			if err == nil {
				return
			}
			restore := maps.Clone(st.skipped.Get())
			for _, id := range ids {
				delete(restore, id)
			}
			st.skipped.Set(restore)
			st.err.Set(fmt.Sprintf(i18n.T("chat.gateFailed"), gateErrorText(err)))
		})
	}()
}

func (m *Model) ResendGate(taskID, gateID string) {
	st := gateUiFor(m, taskID)
	if gateID == "" || st.resendPending.Get()[gateID] {
		return
	}
	next := maps.Clone(st.resendPending.Get())
	if next == nil {
		next = map[string]bool{}
	}
	next[gateID] = true
	st.resendPending.Set(next)
	st.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.resend", map[string]any{"gateId": gateID}, nil)
		m.dispatch(func() {
			cur := maps.Clone(st.resendPending.Get())
			delete(cur, gateID)
			st.resendPending.Set(cur)
			if err != nil {
				st.err.Set(fmt.Sprintf(i18n.T("chat.gateFailed"), gateErrorText(err)))
			}
		})
	}()
}
