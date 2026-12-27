package chat

import (
	"context"
	"errors"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
)

func (m *Model) unsubscribe(s *session) {
	if s == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	args := map[string]any{"taskId": s.id}
	if s.tabID != "" {
		args["tab"] = s.tabID
	}
	_ = m.do(ctx, "transcript.unsubscribe", args, nil)
}

func (m *Model) resetSubscribe(s *session) {
	if s == nil {
		return
	}
	s.subSeq++
	if s.cancelSub != nil {
		s.cancelSub()
		s.cancelSub = nil
	}
	s.subscribed = false
	s.subscribing = false
	s.subRetrying = false
	s.subAttempts = 0
}

func (m *Model) subscribe(s *session) {
	if s == nil || s.id == "" || s.subscribed || s.subscribing {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	s.subscribing = true
	m.publish(s)
	m.attemptSubscribe(s, s.subSeq)
}

func (m *Model) attemptSubscribe(s *session, seq int) {
	if s == nil || seq != s.subSeq || s.id == "" {
		return
	}
	id := s.id
	tab := s.tabID
	cursor := s.cursor
	go func() {
		args := map[string]any{"taskId": id}
		if tab != "" {
			args["tab"] = tab
		}
		if cursor != "" {
			args["cursor"] = cursor
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "transcript.subscribe", args, nil)
		m.dispatch(func() { m.finishSubscribe(s, seq, err) })
	}()
}

func (m *Model) finishSubscribe(s *session, seq int, err error) {
	if s == nil || seq != s.subSeq {
		return
	}
	if err == nil {
		s.subscribing = false
		s.subscribed = true
		s.subRetrying = false
		s.subAttempts = 0
		s.subErr = ""
		s.cancelSub = nil
		m.publish(s)
		return
	}
	s.subscribed = false
	s.subErr = kit.ErrorText(err)
	if permanentSubscribeError(err) || s.subAttempts >= len(m.subBackoff) {
		s.subscribing = false
		s.subRetrying = false
		m.publish(s)
		return
	}
	delay := m.subBackoff[s.subAttempts]
	s.subAttempts++
	s.subRetrying = true
	m.publish(s)
	s.cancelSub = m.after(delay, func() {
		s.cancelSub = nil
		if seq == s.subSeq {
			m.attemptSubscribe(s, seq)
		}
	})
}

func permanentSubscribeError(err error) bool {
	var api *bridge.APIError
	if !errors.As(err, &api) {
		return false
	}
	switch api.Code {
	case "TASK_NOT_FOUND", "NOT_FOUND", "FORBIDDEN", "BAD_ARGS", "UNKNOWN_OP", "UNKNOWN_MACHINE":
		return true
	}
	return false
}

func (m *Model) Resubscribe() {
	s := m.current()
	if s == nil || !s.loaded {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	m.publish(s)
	m.subscribe(s)
}

func (m *Model) reconnect() {
	if p := m.past; p != nil && !p.loaded && !p.loading {
		m.startLoad(p)
	}
	s := m.current()
	if s == nil || s.detached {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	s.liveTried = false
	if s.loaded {
		m.publish(s)
		m.subscribe(s)
		m.startLive(s)
		return
	}
	if !s.loading {
		s.status = StatusLoading
		m.publish(s)
		m.startLoad(s)
	}
}
