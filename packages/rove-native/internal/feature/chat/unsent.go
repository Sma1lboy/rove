package chat

import (
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

func (m *Model) reconcilePending(s *session) bool {
	if len(s.pending) == 0 {
		return false
	}
	msgs := s.transcript.UserMessagesAfter(-1)
	used := map[int]bool{}
	keep := s.pending[:0]
	for _, p := range s.pending {
		if p.Failed && !p.Uncertain {
			keep = append(keep, p)
			continue
		}
		key := normalizeText(p.Text.Peek())
		keyPrompt := normalizeText(p.Prompt)
		matched := false
		for _, msg := range msgs {
			if used[msg.Index] || msg.Index <= p.afterIndex {
				continue
			}
			msgText := normalizeText(msg.Text)
			if msgText == key || (keyPrompt != "" && msgText == keyPrompt) {
				used[msg.Index] = true
				matched = true
				break
			}
		}
		if matched {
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

func (m *Model) RetryUnsent(key string) {
	s := m.current()
	if s == nil || s.sending {
		return
	}
	var p *Entry
	for _, q := range s.pending {
		if q.Key == key && q.Failed && !q.Pending {
			p = q
			break
		}
	}
	if p == nil {
		return
	}
	if !m.app.IsOpen() {
		p.Reason = i18n.T("chat.offline")
		p.Unsent.Set(UnsentState{Failed: true, Uncertain: p.Uncertain, Reason: p.Reason})
		m.publish(s)
		m.persistChat()
		return
	}
	text := p.Text.Peek()
	prompt := p.Prompt
	if prompt == "" {
		prompt = text
	}
	attachments := append([]feature.Attachment(nil), p.Attachments...)
	once := p.once
	if once == "" {
		once = newOnce()
	}
	if s.unsent != nil && s.unsent.prompt == prompt && p.once == "" {
		once = newOnce()
	}
	p.Pending = true
	p.Failed = false
	p.Uncertain = false
	p.Reason = ""
	p.once = once
	p.Unsent.Set(UnsentState{Pending: true})
	s.sending = true
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
	m.launchSend(s, p, text, prompt, once, attachments)
}

func (m *Model) EditUnsent(key string) {
	s := m.current()
	if s == nil {
		return
	}
	idx := -1
	for i, q := range s.pending {
		if q.Key == key && q.Failed {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	p := s.pending[idx]
	s.pending = append(s.pending[:idx], s.pending[idx+1:]...)
	if p.once != "" && s.unsent != nil && s.unsent.once == p.once {
		s.unsent = nil
	}
	live := s.draft
	if m.isCurrent(s) {
		live = m.Draft.Peek()
	}
	text := p.Text.Peek()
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
	m.mergeAttachments(s, p.Attachments)
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
}

func (m *Model) RemoveUnsent(key string) {
	s := m.current()
	if s == nil {
		return
	}
	idx := -1
	for i, q := range s.pending {
		if q.Key == key && q.Failed {
			idx = i
			break
		}
	}
	if idx < 0 {
		return
	}
	p := s.pending[idx]
	s.pending = append(s.pending[:idx], s.pending[idx+1:]...)
	if p.once != "" && s.unsent != nil && s.unsent.once == p.once {
		s.unsent = nil
	}
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
}
