package inbox

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"strings"
	"time"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func (m *Model) markAnswered(id string) {
	m.mu.Lock()
	m.answered[id] = true
	m.mu.Unlock()
	m.post(func() { m.setFlag(m.Answered, id, true) })
}

func (m *Model) markAnsweredNow(id string) {
	m.mu.Lock()
	m.answered[id] = true
	m.mu.Unlock()
	m.setFlag(m.Answered, id, true)
}

func (m *Model) isAnswered(gate Gate) bool {
	if gate.Status == "answered" {
		return true
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.answered[gate.ID]
}

func gateDraftKey(id string) string { return "gate/" + id }

type GateReply struct {
	Delivered bool `json:"delivered"`
	Pending   bool `json:"pending"`
}

func (m *Model) answerClaimed(ctx context.Context, gate Gate, option, text string, look *avatar.Look) (GateReply, error) {
	args := map[string]any{"gateId": gate.ID, "background": true}
	if option != "" {
		args["option"] = option
	} else {
		args["text"] = text
	}
	if look != nil {
		args["look"] = look
	}
	var reply GateReply
	err := m.do(ctx, "gate.answer", args, &reply)
	return reply, err
}

func (m *Model) AnswerSync(ctx context.Context, gate Gate, option, text string) (bool, GateReply, error) {
	return m.AnswerWithLookSync(ctx, gate, option, text, nil)
}

func (m *Model) AnswerWithLookSync(ctx context.Context, gate Gate, option, text string, look *avatar.Look) (bool, GateReply, error) {
	if m.isAnswered(gate) {
		return false, GateReply{}, nil
	}
	key := "gate:" + gate.ID
	if !m.claim(key) {
		return false, GateReply{}, nil
	}
	defer m.release(key)
	reply, err := m.answerClaimed(ctx, gate, option, text, look)
	if err != nil {
		return true, GateReply{}, err
	}
	m.markAnswered(gate.ID)
	return true, reply, nil
}

func (m *Model) PickedLook(gateID string) (avatar.Look, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	look, ok := m.pickedLooks[gateID]
	return look, ok
}

func (m *Model) SetPickedLook(gateID string, look avatar.Look) {
	m.mu.Lock()
	m.pickedLooks[gateID] = look
	m.mu.Unlock()
	m.LookRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) answerGateAsync(gate Gate, option, text string) {
	if m.isAnswered(gate) {
		return
	}
	key := "gate:" + gate.ID
	if !m.claim(key) {
		return
	}
	if option != "" {
		m.Chosen.Update(func(old map[string]string) map[string]string {
			next := maps.Clone(old)
			if next == nil {
				next = map[string]string{}
			}
			next[gate.ID] = option
			return next
		})
	}
	m.setFlag(m.Busy, key, true)
	var lookPtr *avatar.Look
	if look, ok := m.PickedLook(gate.ID); ok {
		lookPtr = &look
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		reply, err := m.answerClaimed(ctx, gate, option, text, lookPtr)
		m.post(func() {
			if err != nil {
				m.Chosen.Update(func(old map[string]string) map[string]string {
					next := maps.Clone(old)
					delete(next, gate.ID)
					return next
				})
				m.toastNow("error", errorText(err))
				m.setFlag(m.Busy, key, false)
				m.release(key)
				return
			}
			m.markAnsweredNow(gate.ID)
			label := text
			if option != "" {
				label = option
				for _, o := range gate.Options {
					if o.Key == option {
						label = o.Label
						break
					}
				}
			}
			m.AnsweredText.Update(func(old map[string]string) map[string]string {
				next := maps.Clone(old)
				if next == nil {
					next = map[string]string{}
				}
				next[gate.ID] = label
				return next
			})
			if text != "" {
				m.SetDraft(gateDraftKey(gate.ID), "")
			}
			if !reply.Delivered && !reply.Pending {
				m.toastNow("info", i18n.Peek("inbox.gateKept"))
			}
			m.setFlag(m.Busy, key, false)
			m.release(key)
		})
	}()
}

func (m *Model) ResendGateSync(ctx context.Context, gateID string) error {
	return m.do(ctx, "gate.resend", map[string]any{"gateId": gateID}, nil)
}

func (m *Model) resendAsync(gateID string) {
	key := "resend:" + gateID
	if !m.claim(key) {
		return
	}
	m.setFlag(m.Busy, key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.ResendGateSync(ctx, gateID)
		m.post(func() {
			m.release(key)
			m.setFlag(m.Busy, key, false)
			if err != nil {
				m.toastNow("error", errorText(err))
			}
		})
	}()
}

func (m *Model) SkipSync(ctx context.Context, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	for _, id := range ids {
		m.setFlag(m.Skipped, id, true)
	}
	err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
	if err != nil {
		for _, id := range ids {
			m.setFlag(m.Skipped, id, false)
		}
		return err
	}
	return nil
}

func (m *Model) skipAsync(ids []string) {
	if len(ids) == 0 {
		return
	}
	for _, id := range ids {
		m.setFlag(m.Skipped, id, true)
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "gate.skip", map[string]any{"gateIds": ids}, nil)
		m.post(func() {
			if err != nil {
				for _, id := range ids {
					m.setFlag(m.Skipped, id, false)
				}
				var api *bridge.APIError
				if errors.As(err, &api) && api.Code == "GATE_NOT_OPEN" {
					m.toastNow("error", i18n.Peek("inbox.skipSettled"))
				} else {
					m.toastNow("error", errorText(err))
				}
				return
			}
			undo := func() {
				go func() {
					ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
					defer cancel()
					uerr := m.do(ctx, "gate.unskip", map[string]any{"gateIds": ids}, nil)
					m.post(func() {
						if uerr != nil {
							var api *bridge.APIError
							if errors.As(uerr, &api) && api.Code == "GATE_NOT_OPEN" {
								m.toastNow("error", i18n.Peek("inbox.skipSettled"))
							} else {
								m.toastNow("error", errorText(uerr))
							}
							return
						}
						for _, id := range ids {
							m.setFlag(m.Skipped, id, false)
						}
					})
				}()
			}
			m.toastActionNow("info", i18n.Peek("inbox.skipped"), i18n.Peek("inbox.undo"), undo, "inbox-skip-"+strings.Join(ids, ","), 8*time.Second)
		})
	}()
}

func GateLookOf(g Gate) (avatar.Look, bool) {
	if len(g.Look) == 0 || string(g.Look) == "null" {
		return avatar.Look{}, false
	}
	var l avatar.Look
	if json.Unmarshal(g.Look, &l) != nil {
		return avatar.Look{}, false
	}
	return l, true
}

func (m *Model) CurrentLook(g Gate) (avatar.Look, bool) {
	if l, ok := m.PickedLook(g.ID); ok {
		return l, true
	}
	return GateLookOf(g)
}
