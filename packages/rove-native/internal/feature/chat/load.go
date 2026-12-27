package chat

import (
	"context"
	"fmt"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) ensureLoaded(s *session) {
	if !m.app.IsOpen() || s.detached {
		return
	}
	if s.loaded {
		if !s.subscribed && !s.subscribing {
			m.subscribe(s)
		}
		m.startLive(s)
		return
	}
	if !s.loading {
		m.startLoad(s)
	}
}

func (m *Model) Retry() {
	s := m.shown()
	if s == nil {
		return
	}
	s.gen++
	m.stopSettle(s)
	m.resetSubscribe(s)
	m.stopLive(s, true)
	s.loaded = false
	s.loading = false
	s.loadFails = 0
	s.subErr = ""
	s.terminal = nil
	s.status = StatusLoading
	s.errMsg = ""
	s.cursor = ""
	s.older = ""
	s.olderStalled = false
	s.byIndex = map[int]*Entry{}
	s.baseEntries = nil
	s.liveEntries = nil
	s.entries = nil
	s.transcript = NewTranscript()
	m.publish(s)
	m.startLoad(s)
}

func scopeRead(args map[string]any, tab, past string) {
	if past != "" {
		args["session"] = past
	} else if tab != "" {
		args["tab"] = tab
	}
}

func (m *Model) startLoad(s *session) {
	if s.loading {
		return
	}
	s.loading = true
	s.gen++
	gen := s.gen
	if s.loadFails == 0 {
		s.status = StatusLoading
		s.errMsg = ""
	}
	m.publish(s)
	id := s.id
	tab, past := s.tabID, s.past
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		args := map[string]any{"taskId": id, "limit": pageSize}
		scopeRead(args, tab, past)
		var read bridge.TranscriptRead
		err := m.do(ctx, "output.read", args, &read)
		m.dispatch(func() { m.finishLoad(s, gen, read, err) })
	}()
}

func (m *Model) finishLoad(s *session, gen int, read bridge.TranscriptRead, err error) {
	if gen != s.gen {
		return
	}
	s.loading = false
	if err != nil {
		m.loadFailed(s, gen, err)
		return
	}
	s.loadFails = 0
	m.applyReadTo(s, read)
}

func (m *Model) loadFailed(s *session, gen int, err error) {
	if kit.Offline(err) {
		// reconnect loads it again.
		s.status = StatusLoading
		m.publish(s)
		return
	}
	if permanentSubscribeError(err) {
		s.status = StatusError
		s.errMsg = i18n.Peek("chat.loadFailed") + kit.ErrorText(err)
		m.publish(s)
		return
	}
	delay := 15 * time.Second
	if s.loadFails < len(m.subBackoff) {
		delay = m.subBackoff[s.loadFails]
	}
	s.loadFails++
	if s.loadFails >= 5 {
		s.status = StatusError
		s.errMsg = fmt.Sprintf(i18n.Peek("chat.loadRetrying"), kit.ErrorText(err))
	}
	s.loading = true
	m.publish(s)
	m.after(delay, func() {
		if gen != s.gen {
			return
		}
		s.loading = false
		if !s.detached && m.isCurrent(s) {
			m.startLoad(s)
		}
	})
}

func (m *Model) applyRead(read bridge.TranscriptRead) {
	s := m.current()
	if s == nil {
		return
	}
	m.applyReadTo(s, read)
}

func (m *Model) applyReadTo(s *session, read bridge.TranscriptRead) {
	m.stopSettle(s)
	m.resetSubscribe(s)
	s.subErr = ""
	s.transcript = NewTranscript()
	s.byIndex = map[int]*Entry{}
	s.loading = false
	s.loaded = true
	s.errMsg = ""
	s.startedOver = read.StartedOver
	if read.Source == "terminal" {
		s.cursor = ""
		s.older = ""
		s.olderStalled = false
		s.terminal = tailOf(read.Terminal)
		s.status = StatusTerminal
		m.clearLive(s)
		m.rebuild(s)
		m.publish(s)
		if !s.detached && s.past == "" {
			m.subscribe(s)
			m.startLive(s)
		}
		return
	}
	if read.Source != "history" || read.History == nil {
		s.cursor = ""
		s.older = ""
		s.terminal = nil
		s.status = StatusEmpty
		m.clearLive(s)
		m.rebuild(s)
		m.publish(s)
		if !s.detached && s.past == "" {
			m.subscribe(s)
			m.startLive(s)
		}
		return
	}
	m.clearLive(s)
	s.terminal = nil
	s.transcript.Merge(read.History.Messages, read.History.FirstIndex)
	s.cursor = deref(read.Cursor)
	if read.OlderCursor != nil {
		s.older = *read.OlderCursor
	} else {
		s.older = ""
	}
	s.status = StatusReady
	if m.reconcilePending(s) {
		m.persistChat()
	}
	m.rebuild(s)
	m.publish(s)
	if !s.detached && s.past == "" {
		m.subscribe(s)
		m.startLive(s)
	}
}

func tailOf(t *bridge.TerminalTail) []string {
	if t == nil || len(t.Tail) == 0 {
		return nil
	}
	return append([]string(nil), t.Tail...)
}

func (m *Model) applyUpdate(ev bridge.TranscriptUpdate) {
	if ev.TaskID == "" {
		return
	}
	s := m.sessions[chatKey(ev.TaskID, ev.Tab)]
	if s == nil {
		return
	}
	if ev.Source == "terminal" {
		m.stopSettle(s)
		s.transcript = NewTranscript()
		s.byIndex = map[int]*Entry{}
		s.terminal = tailOf(ev.Terminal)
		s.cursor = ""
		s.older = ""
		s.status = StatusTerminal
		s.loaded = true
		s.errMsg = ""
		m.rebuild(s)
		m.publish(s)
		return
	}
	if ev.Reset {
		s.startedOver = ev.StartedOver
		m.stopSettle(s)
		s.transcript = NewTranscript()
		s.byIndex = map[int]*Entry{}
		s.terminal = nil
		s.errMsg = ""
		if ev.Source == "history" && ev.History != nil {
			s.transcript.Merge(ev.History.Messages, ev.History.FirstIndex)
			s.cursor = deref(ev.Cursor)
			if ev.OlderCursor != nil {
				s.older = *ev.OlderCursor
			} else {
				s.older = ""
			}
			s.status = StatusReady
			s.loaded = true
		} else {
			s.cursor = ""
			s.older = ""
			s.status = StatusEmpty
			s.loaded = true
		}
		if m.reconcilePending(s) {
			m.persistChat()
		}
		for _, e := range s.byIndex {
			e.Done.Set(true)
		}
		m.rebuild(s)
		m.publish(s)
		return
	}
	if ev.Source == "history" && ev.History != nil {
		s.terminal = nil
		s.transcript.Merge(ev.History.Messages, ev.History.FirstIndex)
		if ev.Cursor != nil {
			s.cursor = *ev.Cursor
		}
		if ev.OlderCursor != nil {
			s.older = *ev.OlderCursor
		}
		if s.status != StatusReady {
			s.status = StatusReady
		}
		s.loaded = true
		s.errMsg = ""
		if m.reconcilePending(s) {
			m.persistChat()
		}
		m.rebuild(s)
		m.publish(s)
	}
}

func (m *Model) LoadOlder() {
	s := m.shown()
	if s == nil || s.older == "" || s.loadingOlder {
		return
	}
	s.loadingOlder = true
	s.olderStalled = false
	m.OlderTop.Set(false)
	m.publish(s)
	older := s.older
	id := s.id
	tab, past := s.tabID, s.past
	gen := s.gen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		args := map[string]any{
			"taskId": id, "cursor": older, "source": "history", "limit": pageSize,
		}
		scopeRead(args, tab, past)
		var read bridge.TranscriptRead
		err := m.do(ctx, "output.read", args, &read)
		m.dispatch(func() {
			if gen != s.gen {
				return
			}
			s.loadingOlder = false
			if err != nil {
				s.olderStalled = true
				m.publish(s)
				kit.Toast(m.ctx, "", i18n.Peek("chat.loadOlderFailed")+kit.ErrorText(err))
				return
			}
			if read.History != nil {
				s.transcript.Merge(read.History.Messages, read.History.FirstIndex)
			}
			if read.OlderCursor != nil {
				s.older = *read.OlderCursor
			} else {
				s.older = ""
			}
			m.rebuild(s)
			m.publish(s)
		})
	}()
}
