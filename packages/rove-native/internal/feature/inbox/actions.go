package inbox

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/gateask"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const showPick = 300 * time.Millisecond

func errorText(err error) string {
	var api *bridge.APIError
	switch {
	case errors.Is(err, bridge.ErrNotConnected) || (errors.As(err, &api) && api.Code == "NOT_CONNECTED"):
		return i18n.T("inbox.notConnected")
	case errors.As(err, &api) && api.Code == "UNKNOWN_OP":
		return i18n.T("inbox.oldBridge")
	case errors.As(err, &api) && api.Code == "AWAITING_PERMISSION":
		return i18n.T("inbox.atMenu")
	case errors.As(err, &api) && api.Message != "":
		return api.Message
	case errors.As(err, &api):
		return api.Code
	case errors.Is(err, context.DeadlineExceeded):
		return i18n.T("inbox.timedOut")
	}
	return err.Error()
}

func gateDraftKey(id string) string { return "gate/" + id }

func (m *Model) answer(gate state.Gate, option, text string) {
	key := "gate:" + gate.ID
	if _, done := m.answered.Peek()[gate.ID]; done || !m.claim(key) {
		return
	}
	args := map[string]any{"gateId": gate.ID, "background": true}
	if option != "" {
		args["option"] = option
		put(m.chosen, gate.ID, option)
	} else {
		args["text"] = text
	}
	if look, ok := m.picked[gate.ID]; ok {
		args["look"] = look
	}
	m.step.Set(gate.ID)
	put(m.busy, key, true)
	var reply struct {
		Delivered bool `json:"delivered"`
		Pending   bool `json:"pending"`
	}
	m.call(20*time.Second, "gate.answer", args, &reply, func(err error) {
		drop(m.busy, key)
		m.release(key)
		if err != nil {
			drop(m.chosen, gate.ID)
			m.fail(err)
			return
		}
		if !reply.Delivered && !reply.Pending {
			m.toast("info", i18n.T("inbox.gateKept"))
		}
		label := text
		if option != "" {
			label = gateask.OptionLabel(gate.Options, option)
		} else if sig := m.draft(gateDraftKey(gate.ID)); sig.Peek() != "" {
			sig.Set("")
		}
		put(m.answered, gate.ID, label)
		settle := func() {
			drop(m.chosen, gate.ID)
			if m.step.Peek() == gate.ID {
				m.step.Set("")
			}
		}
		if option == "" || m.ctx == nil {
			settle()
			return
		}
		m.ctx.After(showPick, settle)
	})
}

func (m *Model) resend(gateID string) {
	key := "resend:" + gateID
	if !m.claim(key) {
		return
	}
	put(m.busy, key, true)
	m.call(15*time.Second, "gate.resend", map[string]any{"gateId": gateID}, nil, func(err error) {
		m.release(key)
		drop(m.busy, key)
		m.fail(err)
	})
}

func (m *Model) gateFailed(err error) {
	var api *bridge.APIError
	if errors.As(err, &api) && api.Code == "GATE_NOT_OPEN" {
		m.toast("error", i18n.T("inbox.skipSettled"))
		return
	}
	m.fail(err)
}

func (m *Model) skip(ids []string) {
	if len(ids) == 0 {
		return
	}
	for _, id := range ids {
		put(m.skipped, id, true)
	}
	args := map[string]any{"gateIds": ids}
	m.call(15*time.Second, "gate.skip", args, nil, func(err error) {
		if err != nil {
			drop(m.skipped, ids...)
			m.gateFailed(err)
			return
		}
		if m.ctx == nil {
			return
		}
		m.ctx.AddToast(ui.Toast{
			ID: "inbox-skip-" + ids[0], Title: i18n.T("inbox.skipped"), Action: i18n.T("inbox.undo"), Timeout: 8 * time.Second,
			OnAction: func() {
				m.call(15*time.Second, "gate.unskip", args, nil, func(err error) {
					if err != nil {
						m.gateFailed(err)
						return
					}
					drop(m.skipped, ids...)
				})
			},
		})
	})
}

func (m *Model) episode(row state.Attention, action string) {
	if action == "read" && !row.Unread {
		return
	}
	if (row.GateID != "" || row.State == "decision_needed") && action != "read" {
		return
	}
	args := map[string]any{"action": action, "at": row.At, "taskId": row.TaskID}
	if row.GateID != "" {
		args["gateId"] = row.GateID
	} else if row.EpisodeKey != "" {
		args["key"] = row.EpisodeKey
	}
	m.call(15*time.Second, "attention.update", args, nil, m.fail)
}

func (m *Model) mark(card Card, action string) {
	if card.Row == nil {
		return
	}
	if !canHandle(card) {
		if peek := buildPeek(card, m.app.Payload.Peek()); peek != nil && m.peeked.Peek() != card.Key {
			m.togglePeek(card)
		}
		m.toast("info", i18n.T("inbox.answerFirst"))
		return
	}
	if action == "later" && card.Row.Later {
		action = "restore"
	}
	if m.peeked.Peek() == card.Key {
		m.closePeek()
	}
	m.episode(*card.Row, action)
}

func clearable(cards []Card) []Card {
	var out []Card
	for _, c := range cards {
		if canHandle(c) && !c.Row.Later {
			out = append(out, c)
		}
	}
	return out
}

func (m *Model) handleAll() {
	m.confirm.Set(false)
	attention, _ := m.cards()
	for _, c := range clearable(attention) {
		m.mark(c, "handle")
	}
}

func (m *Model) resume(rows []state.Attention) {
	if !m.claim("resume") {
		return
	}
	put(m.busy, "resume", true)
	targets := []map[string]any{{}}
	if rows != nil {
		targets = targets[:0]
		for _, row := range rows {
			targets = append(targets, map[string]any{"taskId": row.TaskID, "tabId": row.TabID})
		}
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var held, failed int
		var message string
		var first error
		for _, args := range targets {
			var reply struct {
				Results []struct {
					Status string `json:"status"`
					Error  string `json:"error"`
					Code   string `json:"code"`
				} `json:"results"`
			}
			if err := m.app.Client.Request(ctx, "task.resumeInterrupted", args, &reply); err != nil {
				first = err
				break
			}
			for _, r := range reply.Results {
				switch {
				case r.Status != "failed":
				case r.Code == "AWAITING_PERMISSION":
					held++
				default:
					failed++
					message = r.Error
				}
			}
		}
		m.app.Post(func() {
			m.release("resume")
			drop(m.busy, "resume")
			m.fail(first)
			if held > 0 {
				m.toast("error", fmt.Sprintf(i18n.T("inbox.resumeHeld"), held))
			}
			if failed > 0 {
				m.toast("error", fmt.Sprintf(i18n.T("inbox.resumeFailed"), failed, message))
			}
		})
	}()
}
