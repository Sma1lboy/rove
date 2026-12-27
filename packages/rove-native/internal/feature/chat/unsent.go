package chat

import (
	"cmp"
	"strings"
	"time"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

const (
	stuckAfter = 4 * time.Second
	wholeRunes = 12
)

func isClear(text string) bool {
	f := strings.Fields(strings.ToLower(text))
	return len(f) > 0 && f[0] == "/clear"
}

func sameSaid(said, text string) bool {
	there, here := squashText(said), squashText(text)
	return there == here || (len([]rune(here)) >= wholeRunes && strings.Contains(there, here))
}

func stampMillis(stamp string) int64 {
	t, err := time.Parse(time.RFC3339Nano, stamp)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

// reconcilePending drops the bubbles the transcript now accounts for. A message
// with no answer yet leaves only when the user turn itself shows; an answered
// one also leaves once the agent has replied past it.
func (m *Model) reconcilePending(s *session) bool {
	if len(s.pending) == 0 {
		return false
	}
	entries := s.transcript.Entries()
	last := s.transcript.MaxIndex()
	used := map[int]bool{}
	keep := s.pending[:0]
	for _, p := range s.pending {
		if p.Failed && !p.Uncertain {
			keep = append(keep, p)
			continue
		}
		mark := p.afterIndex
		if mark > last {
			mark = -1
		}
		gone := isClear(p.Text.Peek()) && (p.afterIndex > last || (p.cleared && len(entries) == 0))
		for _, e := range entries {
			if gone {
				break
			}
			if e.Index <= mark {
				continue
			}
			at := stampMillis(e.Timestamp)
			early := mark < 0 && at != 0 && at < p.at
			if p.delivered {
				switch {
				case e.Role == "assistant":
					gone = !p.waits && !early
				case e.Marker == "compaction":
					gone = !p.waits && strings.HasPrefix(strings.TrimSpace(p.Text.Peek()), "/compact")
				case e.Role == "user":
					gone = strings.Contains(squashText(e.Text), squashText(p.Text.Peek()))
				}
				continue
			}
			if e.Role != "user" || used[e.Index] || early {
				continue
			}
			if sameSaid(e.Text, p.Text.Peek()) || sameSaid(e.Text, p.Prompt) {
				used[e.Index] = true
				gone = true
				// A twin still waiting must not be answered by this same turn.
				for _, q := range s.pending {
					if q != p && q.Prompt == p.Prompt && q.afterIndex < e.Index {
						q.afterIndex = e.Index
					}
				}
			}
		}
		if gone {
			if p.once != "" && s.unsent != nil && s.unsent.once == p.once {
				s.unsent = nil
			}
			continue
		}
		keep = append(keep, p)
	}
	changed := len(keep) != len(s.pending)
	s.pending = keep
	return changed
}

func (s *session) stuck() []*Entry {
	var out []*Entry
	for _, p := range s.pending {
		if p.delivered && p.waits && !p.Failed && !s.held(p.followUp) {
			out = append(out, p)
		}
	}
	return out
}

func (s *session) held(id string) bool {
	if id == "" || s.live == nil {
		return false
	}
	for _, f := range s.live.FollowUps {
		if f.ID == id {
			return true
		}
	}
	return false
}

// engineDead is true only when the session's tab says its engine is not running.
func (m *Model) engineDead(s *session) bool {
	tab := cmp.Or(s.tabID, s.liveTabID)
	for _, t := range m.app.Tabs.Get()[s.id] {
		if t.ID == tab {
			return t.EngineAlive != nil && !*t.EngineAlive
		}
	}
	return false
}

// armStuck marks a message that waited out a turn and never showed as maybe lost.
func (m *Model) armStuck(s *session) {
	idle := s.live != nil && !s.live.Working && !s.live.Compacting && s.live.Ask == nil
	// Nothing will take a queued message off a dead engine, so do not wait.
	dead, wait := m.engineDead(s), stuckAfter
	if dead {
		wait = 0
	}
	if !idle && !dead || len(s.stuck()) == 0 {
		if s.stuckCancel != nil {
			s.stuckCancel()
			s.stuckCancel = nil
		}
		return
	}
	if s.stuckCancel != nil {
		return
	}
	s.stuckCancel = m.after(wait, func() {
		s.stuckCancel = nil
		for _, p := range s.stuck() {
			p.Failed, p.Uncertain, p.sending, p.delivered = true, true, false, false
			p.Unsent.Set(UnsentState{Failed: true, Uncertain: true})
		}
		m.rebuild(s)
		m.publish(s)
		m.persistChat()
	})
}

func (m *Model) pendingIndex(s *session, key string, ok func(*Entry) bool) int {
	for i, q := range s.pending {
		if q.Key == key && ok(q) {
			return i
		}
	}
	return -1
}

func (m *Model) RetryUnsent(key string) {
	s := m.current()
	if s == nil {
		return
	}
	i := m.pendingIndex(s, key, func(q *Entry) bool { return q.Failed && !q.Pending })
	if i < 0 {
		return
	}
	p := s.pending[i]
	if !m.app.IsOpen() {
		p.Reason = i18n.T("chat.offline")
		p.Unsent.Set(UnsentState{Failed: true, Uncertain: p.Uncertain, Reason: p.Reason})
		m.publish(s)
		m.persistChat()
		return
	}
	text := p.Text.Peek()
	if p.Prompt == "" {
		p.Prompt = text
	}
	// An unanswered attempt keeps its once, so the engine takes it one time.
	if p.once == "" {
		p.once = newOnce()
		p.at = time.Now().UnixMilli()
		p.afterIndex = s.transcript.MaxIndex()
	}
	if s.unsent != nil && s.unsent.once == p.once {
		s.unsent = nil
	}
	p.Pending = true
	p.Failed = false
	p.Uncertain = false
	p.Reason = ""
	p.Unsent.Set(UnsentState{})
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
	m.launchSend(s, outbound{p: p, text: text, prompt: p.Prompt, attachments: append([]feature.Attachment(nil), p.Attachments...), followUp: p.waits && m.chatsAsBot(s.id)})
}

func (m *Model) takeUnsent(s *session, key string) *Entry {
	i := m.pendingIndex(s, key, func(q *Entry) bool { return q.Failed })
	if i < 0 {
		return nil
	}
	p := s.pending[i]
	s.pending = append(s.pending[:i], s.pending[i+1:]...)
	if p.once != "" && s.unsent != nil && s.unsent.once == p.once {
		s.unsent = nil
	}
	return p
}

func (m *Model) EditUnsent(key string) {
	s := m.current()
	if s == nil {
		return
	}
	p := m.takeUnsent(s, key)
	if p == nil {
		return
	}
	m.backToBox(s, p.Text.Peek())
	m.mergeAttachments(s, p.Attachments)
	m.Attachments.Set(s.attachments)
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
}

// backToBox puts a message back above whatever is being typed.
func (m *Model) backToBox(s *session, text string) {
	live := s.draft
	if m.isCurrent(s) {
		live = m.Draft.Peek()
	}
	restored := live
	switch {
	case strings.TrimSpace(live) == "":
		restored = text
	case !strings.Contains(live, text):
		restored = text + "\n" + live
	}
	s.draft = restored
	m.syncDraftAsk(s, restored)
	if m.isCurrent(s) {
		m.Draft.Set(restored)
		m.syncDraftAskSignal(s)
	}
}

func (m *Model) RemoveUnsent(key string) {
	s := m.current()
	if s == nil || m.takeUnsent(s, key) == nil {
		return
	}
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
}
