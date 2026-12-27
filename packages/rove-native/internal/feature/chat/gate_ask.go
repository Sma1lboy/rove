package chat

import (
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"sort"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/gateask"
	"rove-native/internal/i18n"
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
				s.Width(s.Fill), s.Gap(8), s.PaddingBottom(16), s.Align(s.Center),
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
		ui.Dynamic(func() {
			gateask.Steps(app, gateask.StepsProps{
				Key: "chat-gate:" + grp.key, Count: len(grp.gates),
				Current: func() int {
					current := gateCurrent(st, gateGroupByKey(app, st, grp.key)).ID
					return slices.IndexFunc(grp.gates, func(g bridge.GateRow) bool { return g.ID == current })
				},
				Done:   func(i int) bool { _, done := st.answered.Get()[grp.gates[i].ID]; return done },
				Busy:   func() bool { return st.pending.Get() != "" },
				OnPick: func(i int) { st.view.Set(grp.gates[i].ID) },
			})
		})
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
	ui.DynamicOn(func() string {
		answer, answered := st.answered.Get()[gate.ID]
		_, face := gateLook(st.looks.Get(), gate)
		return fmt.Sprint(answer, answered, face, len(gateSkipIDs(app, st, gate.TaskID, grp.key)) > 0)
	}, func(string) {
		ui.Untrack(func() bool { drawGateCard(app, m, st, gate, grp); return true })
	})
}

func drawGateCard(app *state.App, m *Model, st *gateUI, gate bridge.GateRow, grp gateGroup) {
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
		var skip func()
		if !wasAnswered && ui.Untrack(func() bool { return len(gateSkipIDs(app, st, gate.TaskID, grp.key)) > 0 }) {
			skip = func() {
				if !pending() {
					m.SkipGateGroup(gate.TaskID, gate.ID, grp.key)
				}
			}
		}
		size := bodySize(app)
		gateask.Question(app, "chat-gate:"+gate.ID, gate.Question, size, skip)
		gateask.Context(app, gate.Context)
		gateFace(app, st, gate, wasAnswered)
		if wasAnswered {
			gateask.Answered(app, answered)
			return
		}
		options := make([]state.Option, len(gate.Options))
		for i, o := range gate.Options {
			options[i] = state.Option{Key: o.Key, Label: o.Label, Detail: o.Detail}
		}
		gateask.Choices(app, gateask.ChoicesProps{
			Key: "chat-gate-option:" + gate.ID, Options: options, Recommended: gate.Recommended, Busy: pending, Size: size,
			Chosen: func() string {
				if st.pending.Get() != gate.ID {
					return ""
				}
				return st.picked.Get()
			},
			OnPick: func(key string) { m.AnswerGate(gate.TaskID, gate.ID, key) },
		})
	})
}

// gateLook is the face the question offers, with the person's edit over it.
func gateLook(looks map[string]avatar.Look, gate bridge.GateRow) (avatar.Look, bool) {
	if look, ok := looks[gate.ID]; ok {
		return look, true
	}
	var look avatar.Look
	if len(gate.Look) == 0 || string(gate.Look) == "null" || json.Unmarshal(gate.Look, &look) != nil {
		return look, false
	}
	return look, true
}

func gateFace(app *state.App, st *gateUI, gate bridge.GateRow, answered bool) {
	if _, ok := gateLook(st.looks.Peek(), gate); !ok {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
		ui.DynamicOn(func() string {
			look, _ := gateLook(st.looks.Get(), gate)
			return fmt.Sprint(look)
		}, func(string) {
			look, _ := gateLook(st.looks.Peek(), gate)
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
			look, _ := gateLook(st.looks.Get(), gate)
			return fmt.Sprint(look, app.Palette.Get().Dark)
		}, func(string) {
			look, _ := gateLook(st.looks.Peek(), gate)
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
	ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
		gateask.Owed(app, gateask.OwedProps{
			Key: "chat-gate-owed:" + gate.ID, Answer: gatePickedText(gate), Unsure: gate.Unsure,
			Busy:   func() bool { return st.resendPending.Get()[gate.ID] },
			Resend: func() { m.ResendGate(gate.TaskID, gate.ID) },
		})
	})
}
