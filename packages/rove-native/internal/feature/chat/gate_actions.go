package chat

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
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

func (m *Model) gateSetPending(st *gateUI, gateID, picked string) bool {
	if gateID == "" || st.pending.Get() != "" {
		return false
	}
	st.pending.Set(gateID)
	st.picked.Set(picked)
	st.view.Set("")
	return true
}

func (m *Model) gateFinish(st *gateUI, gateID, text, option string, reply gateAnswerReply, err error) {
	if err != nil {
		st.pending.Set("")
		st.picked.Set("")
		m.gateFailed(err)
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
	// The pick stays on screen long enough to be seen.
	m.after(300*time.Millisecond, func() {
		st.pending.Set("")
		st.picked.Set("")
		next := maps.Clone(st.answered.Peek())
		if next == nil {
			next = map[string]string{}
		}
		next[gateID] = label
		st.answered.Set(next)
		if !reply.Delivered && !reply.Pending {
			m.toast(i18n.Peek("chat.gateKept"))
		}
	})
}

func (m *Model) gateFailed(err error) {
	m.toast(fmt.Sprintf(i18n.Peek("chat.gateFailed"), gateErrorText(err)))
}

func (m *Model) unskipGates(st *gateUI, ids []string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.unskip", map[string]any{"gateIds": ids}, nil)
		m.dispatch(func() {
			var api *bridge.APIError
			switch {
			case errors.As(err, &api) && api.Code == "GATE_NOT_OPEN":
				m.toast(i18n.Peek("chat.unskipLate"))
			case err != nil:
				m.gateFailed(err)
			default:
				restore := maps.Clone(st.skipped.Peek())
				for _, id := range ids {
					delete(restore, id)
				}
				st.skipped.Set(restore)
			}
		})
	}()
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
				if m.ctx != nil {
					m.ctx.ToastAction(i18n.Peek("chat.skipped"), i18n.Peek("chat.undo"), func() { m.unskipGates(st, ids) })
				}
				return
			}
			restore := maps.Clone(st.skipped.Get())
			for _, id := range ids {
				delete(restore, id)
			}
			st.skipped.Set(restore)
			m.gateFailed(err)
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.resend", map[string]any{"gateId": gateID}, nil)
		m.dispatch(func() {
			cur := maps.Clone(st.resendPending.Get())
			delete(cur, gateID)
			st.resendPending.Set(cur)
			if err != nil {
				m.gateFailed(err)
			}
		})
	}()
}
