package chat

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/gateask"
	"rove-native/internal/i18n"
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

func gateOptions(options []bridge.GateOption) []state.Option {
	out := make([]state.Option, len(options))
	for i, o := range options {
		out[i] = state.Option(o)
	}
	return out
}

func gatePickedText(gate bridge.GateRow) string {
	if gate.Answer == nil {
		return ""
	}
	if gate.Answer.Option == "" {
		return gate.Answer.Text
	}
	return gateask.OptionLabel(gateOptions(gate.Options), gate.Answer.Option)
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
				s.FontSize(metaSize(app)), s.Padding(0, 4),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		})
	}, func() {})
	ui.Show(func() bool { return st.notice.Get() != "" }, func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
			ui.Text(func() string { return st.notice.Get() }).Style(
				s.FontSize(metaSize(app)), s.Padding(0, 4),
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
	ui.Column().Key("chat-gate-card:"+gate.ID).Style(
		s.Width(s.Fill), s.Gap(8),
	).Children(func() {
		var skip func()
		if !wasAnswered && len(gateSkipIDs(app, st, gate.TaskID, grp.key)) > 0 {
			skip = func() { m.SkipGateGroup(gate.TaskID, gate.ID, grp.key) }
		}
		gateask.Question(app, "chat-gate:"+gate.ID, gate.Question, bodySize(app), skip)
		gateask.Context(app, gate.Context)
		if wasAnswered {
			gateask.Answered(app, answered)
			return
		}
		gateask.Choices(app, gateask.ChoicesProps{
			Key: "chat-gate-option:" + gate.ID, Options: gateOptions(gate.Options), Recommended: gate.Recommended,
			Chosen: func() string {
				if st.pending.Get() != gate.ID {
					return ""
				}
				return st.picked.Get()
			},
			Busy:   func() bool { return st.pending.Get() != "" },
			Size:   bodySize(app),
			OnPick: func(key string) { m.AnswerGate(gate.TaskID, gate.ID, key) },
		})
	})
}

func owedAnswerCard(app *state.App, m *Model, st *gateUI, gate bridge.GateRow) {
	ui.Column().Key("chat-gate-owed-row:"+gate.ID).Style(s.Width(s.Fill), s.MaxWidth(784)).Children(func() {
		gateask.Owed(app, gateask.OwedProps{
			Key: "chat-gate-owed:" + gate.ID, Answer: gatePickedText(gate), Unsure: gate.Unsure,
			Busy:   func() bool { return st.resendPending.Get()[gate.ID] },
			Resend: func() { m.ResendGate(gate.TaskID, gate.ID) },
		})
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
			label = gateask.OptionLabel(gateOptions(g.Options), option)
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
