package chat

import (
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"sort"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type gateGroup struct {
	key   string
	gates []bridge.GateRow
}

type gateUI struct {
	pending       *ui.Signal[string]
	picked        *ui.Signal[string]
	view          *ui.Signal[string]
	answered      *ui.Signal[map[string]string]
	skipped       *ui.Signal[map[string]bool]
	resendPending *ui.Signal[map[string]bool]
	looks         *ui.Signal[map[string]avatar.Look]
	lookOpen      *ui.Signal[string]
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
		view:          ui.NewSignal(""),
		answered:      ui.NewSignalFunc(map[string]string(nil), maps.Equal),
		skipped:       ui.NewSignalFunc(map[string]bool(nil), maps.Equal),
		resendPending: ui.NewSignalFunc(map[string]bool(nil), maps.Equal),
		looks:         ui.NewSignalFunc(map[string]avatar.Look(nil), func(a, b map[string]avatar.Look) bool { return reflect.DeepEqual(a, b) }),
		lookOpen:      ui.NewSignal(""),
	}
	actual, _ := gateUIs.LoadOrStore(key, st)
	return actual.(*gateUI)
}

// gateGroupKey puts questions asked together on one card. A bot's all go on one.
func gateGroupKey(app *state.App, g bridge.GateRow) string {
	if chatsAsBotNow(app) {
		return "bot"
	}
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
		key := gateGroupKey(app, g)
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
		if g.TaskID != taskID || g.Status != "open" || g.Held || gateGroupKey(app, g) != group {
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
			return len(gateGroups(app, st)) > 0 || len(taskGates(app, "answered")) > 0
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
			})
		}, func() {})
	})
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
							s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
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
	).OnKey(func(k ui.KeyEvent) bool {
		if k.Key != ui.KeyEscape || wasAnswered || pending() || len(gateSkipIDs(app, st, gate.TaskID, grp.key)) == 0 {
			return false
		}
		m.SkipGateGroup(gate.TaskID, gate.ID, grp.key)
		return true
	}).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Text(gate.Question).Style(
				s.FontSize(bodySize(app)), s.FontWeight(s.Regular), s.LineHeight(1.4),
				s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if len(gateSkipIDs(app, st, gate.TaskID, grp.key)) > 0 && !wasAnswered {
				kit.IconButton(app, kit.IconButtonProps{
					Key: "chat-gate-skip:" + gate.ID, Icon: "close", Size: 24, IconSize: 14, Disabled: pending,
					Label:   func() string { return i18n.T("chat.gateSkip") },
					OnClick: func() { m.SkipGateGroup(gate.TaskID, gate.ID, grp.key) },
				})
			}
		})
		if gate.Context != "" {
			ui.Text(gate.Context).Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		gateFace(app, st, gate, wasAnswered)
		if wasAnswered {
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				icons.Icon("check").Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Success }),
				)
				ui.Text(fmt.Sprintf(i18n.T("chat.gateAnswered"), answered)).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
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
							s.Align(s.Start), s.BorderWidth(0),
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
									icons.Icon("star-filled").Style(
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
								s.FontSize(bodySize(app)), s.FontWeight(weight), s.LineHeight(1.2),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							ui.Show(chosen, func() {
								ui.Text(func() string { return i18n.T("chat.selected") }).Style(
									s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Success }),
								)
							}, func() {})
							if opt.Detail != "" {
								ui.Text(opt.Detail).Style(
									s.FontSize(metaSize(app)), s.LineHeight(1.4),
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
	})
}

// gateLook is the face the question offers, with the person's edit over it.
func gateLook(st *gateUI, gate bridge.GateRow) (avatar.Look, bool) {
	if look, ok := st.looks.Get()[gate.ID]; ok {
		return look, true
	}
	var look avatar.Look
	if len(gate.Look) == 0 || string(gate.Look) == "null" || json.Unmarshal(gate.Look, &look) != nil {
		return look, false
	}
	return look, true
}

func gateFace(app *state.App, st *gateUI, gate bridge.GateRow, answered bool) {
	if _, ok := gateLook(st, gate); !ok {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
		ui.DynamicOn(func() string {
			look, _ := gateLook(st, gate)
			return fmt.Sprint(look)
		}, func(string) {
			look, _ := gateLook(st, gate)
			avatar.View(avatar.Props{Look: look, Size: 56})
		})
		if !answered {
			kit.Link(app, "chat-gate-face:"+gate.ID, func() string { return i18n.T("chat.gateFaceEdit") }, func() {
				if st.lookOpen.Peek() == gate.ID {
					st.lookOpen.Set("")
					return
				}
				st.lookOpen.Set(gate.ID)
			}, kit.Ink)
		}
	})
	ui.Show(func() bool {
		return !answered && st.lookOpen.Get() == gate.ID && st.pending.Get() == ""
	}, func() {
		ui.DynamicOn(func() string {
			look, _ := gateLook(st, gate)
			return fmt.Sprint(look, app.Palette.Get().Dark)
		}, func(string) {
			look, _ := gateLook(st, gate)
			avatar.LookPicker(app.Palette.Peek(), "", look, func(next avatar.Look) {
				looks := maps.Clone(st.looks.Peek())
				if looks == nil {
					looks = map[string]avatar.Look{}
				}
				looks[gate.ID] = next
				st.looks.Set(looks)
			})
		})
	}, func() {})
}

func owedAnswerCard(app *state.App, m *Model, st *gateUI, gate bridge.GateRow) {
	resending := func() bool { return st.resendPending.Get()[gate.ID] }
	ui.Column().Key("chat-gate-owed:"+gate.ID).Style(
		s.Width(s.Fill), s.MaxWidth(784), s.Padding(8), s.Gap(6),
		s.Radius(8), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		if text := gatePickedText(gate); text != "" {
			ui.Text(text).Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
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
				s.FontSize(metaSize(app)), s.Grow(1),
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
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color {
						if resending() {
							return app.Palette.Get().Subtle
						}
						return app.Palette.Get().Accent
					}),
				)
			})
		})
		if gate.Unsure {
			ui.Text(func() string { return i18n.T("chat.gateMayRepeat") }).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}
