package chat

import (
	"strconv"
	"strings"
	"sync/atomic"

	"rove-native/internal/feature"
)

func (m *Model) syncDraftAsk(s *session, text string) {
	if s == nil {
		return
	}
	if text == "" {
		s.draftAskID = ""
		s.draftAskSet = false
		s.questionMoved = false
		return
	}
	if !s.draftAskSet {
		s.draftAskID = m.currentAskID(s)
		s.draftAskSet = true
	}
}

func (m *Model) syncDraftAskSignal(s *session) {
	if m.isCurrent(s) {
		m.QuestionMoved.Set(s.questionMoved)
	}
}

func (m *Model) saveDraft() {
	s := m.current()
	if s != nil {
		s.draft = m.Draft.Peek()
		m.syncDraftAsk(s, s.draft)
		m.syncDraftAskSignal(s)
	}
	m.persistChat()
}

func (m *Model) focusInput() {
	if m.input.Valid() {
		m.input.Focus()
	}
}

func (m *Model) SetDraft(text string) {
	if s := m.current(); s != nil {
		s.draft = text
		m.syncDraftAsk(s, text)
		m.syncDraftAskSignal(s)
	}
	m.Draft.Set(text)
	m.persistChat()
}

func (m *Model) InsertText(text string) {
	if m.editor != nil && m.editor.Valid() {
		start, end := m.editor.TextSelection()
		m.editor.ReplaceText(start, end, text)
		m.saveDraft()
		return
	}
	m.SetDraft(m.Draft.Peek() + text)
}

func (m *Model) InsertTextFor(taskID, text string) {
	m.InsertTextForTab(taskID, "", text)
}

func (m *Model) insertFromFeature(taskID, text string, inline bool) bool {
	if taskID == "" {
		return false
	}
	if !inline {
		text += "\n"
	}
	if m.taskID == taskID {
		m.InsertText(text)
		m.focusInput()
		return true
	}
	s := m.sessionFor(taskID, "")
	if s == nil {
		return false
	}
	s.draft += text
	m.persistChat()
	return true
}

func (m *Model) InsertTextForTab(taskID, tabID, text string) {
	if taskID == "" {
		return
	}
	if m.taskID == taskID && (tabID == "" || m.tabID == tabID) {
		m.InsertText(text)
		return
	}
	s := m.sessionFor(taskID, tabID)
	if s == nil {
		return
	}
	s.draft += text
	m.persistChat()
}

func (m *Model) AddAttachment(a feature.Attachment) {
	s := m.current()
	if s == nil {
		return
	}
	m.addAttachmentTo(s, a)
}

func (m *Model) AddAttachmentFor(taskID string, a feature.Attachment) {
	m.AddAttachmentForTab(taskID, "", a)
}

func (m *Model) AddAttachmentForTab(taskID, tabID string, a feature.Attachment) {
	if taskID == "" {
		return
	}
	var s *session
	if m.taskID == taskID && (tabID == "" || m.tabID == tabID) {
		s = m.current()
	} else {
		s = m.sessionFor(taskID, tabID)
	}
	if s == nil {
		return
	}
	m.addAttachmentTo(s, a)
}

func (m *Model) addAttachmentTo(s *session, a feature.Attachment) {
	if a.ID == "" {
		a.ID = "att-" + strconv.FormatUint(attachmentSeq.Add(1), 10)
	}
	s.attachments = append(s.attachments, a)
	if m.isCurrent(s) {
		m.Attachments.Set(append([]feature.Attachment(nil), s.attachments...))
	}
	m.persistChat()
}

func (m *Model) RemoveAttachment(id string) {
	s := m.current()
	if s == nil {
		return
	}
	m.removeAttachmentsFrom(s, []string{id})
}

func (m *Model) RemoveAttachmentsFor(taskID string, ids []string) {
	s := m.sessionForTask(taskID)
	if s == nil {
		return
	}
	m.removeAttachmentsFrom(s, ids)
}

func (m *Model) removeAttachmentsFrom(s *session, ids []string) {
	drop := make(map[string]bool, len(ids))
	for _, id := range ids {
		drop[id] = true
	}
	kept := s.attachments[:0]
	for _, a := range s.attachments {
		if !drop[a.ID] {
			kept = append(kept, a)
		}
	}
	s.attachments = kept
	if m.isCurrent(s) {
		m.Attachments.Set(append([]feature.Attachment(nil), s.attachments...))
	}
	m.persistChat()
}

func (m *Model) ClearAttachments() {
	s := m.current()
	if s == nil {
		return
	}
	s.attachments = nil
	if m.isCurrent(s) {
		m.Attachments.Set(nil)
	}
	m.persistChat()
}

func (m *Model) SetDraftFor(taskID, text string) {
	s := m.sessionForTask(taskID)
	if s == nil {
		s = m.sessionFor(taskID, "")
	}
	if s == nil {
		return
	}
	s.draft = text
	m.syncDraftAsk(s, text)
	if m.isCurrent(s) {
		m.Draft.Set(text)
		m.syncDraftAskSignal(s)
	}
	m.persistChat()
}

func (m *Model) DraftFor(taskID string) string {
	if s := m.sessionForTask(taskID); s != nil {
		return s.draft
	}
	return ""
}

func (m *Model) draftForTab(taskID, tabID string) string {
	if taskID == m.taskID && tabID == m.tabID {
		return m.Draft.Peek()
	}
	if s := m.sessionFor(taskID, tabID); s != nil {
		return s.draft
	}
	return ""
}

func (m *Model) setDraftForTab(taskID, tabID, text string) {
	s := m.sessionFor(taskID, tabID)
	if s == nil {
		return
	}
	s.draft = text
	m.syncDraftAsk(s, text)
	if m.isCurrent(s) {
		m.Draft.Set(text)
		m.syncDraftAskSignal(s)
	}
	m.persistChat()
}

func (m *Model) sendCaptured(taskID, tabID, text string, queued bool) bool {
	if m.taskID != taskID || m.tabID != tabID {
		return false
	}
	live, before := m.Draft.Peek(), m.nextCount
	m.Draft.Set(text)
	m.send(queued)
	if m.nextCount == before {
		m.SetDraft(live)
		return false
	}
	if rest, ok := strings.CutPrefix(live, text); ok {
		live = strings.TrimLeft(rest, "\n ")
	}
	m.SetDraft(live)
	return true
}

func (m *Model) skipAsk() bool {
	s := m.current()
	if s == nil || s.live == nil || s.live.Ask == nil || s.answerPending || !validAskKey(s.live.Ask, "deny") {
		return false
	}
	m.AnswerAsk(s.live.Ask.ID, "deny")
	return true
}

func (m *Model) composerHandle() feature.ComposerHandle {
	return feature.ComposerHandle{
		TaskID:         func() string { return m.taskID },
		TabID:          func() string { return m.tabID },
		Draft:          func() string { return m.Draft.Get() },
		DraftFor:       m.DraftFor,
		SetDraft:       m.SetDraft,
		SetDraftFor:    m.SetDraftFor,
		DraftForTab:    m.draftForTab,
		SetDraftForTab: m.setDraftForTab,
		SendCaptured:   m.sendCaptured,
		SkipAsk:        m.skipAsk,
		Insert:         m.InsertText,
		InsertFor:      m.InsertTextFor,
		InsertForTab:   m.InsertTextForTab,
		Caret: func() int {
			if m.editor != nil && m.editor.Valid() {
				start, _ := m.editor.TextSelection()
				return start
			}
			return len([]rune(m.Draft.Peek()))
		},
		Select: func(start, end int) {
			if m.editor != nil && m.editor.Valid() {
				m.editor.SetTextSelection(start, end)
			}
		},
		Focus: m.focusInput,
		Composing: func() bool {
			return m.editor != nil && m.editor.Valid() && m.editor.Composing()
		},
		Send:    func(queued bool) { m.send(queued) },
		Sending: func() bool { return m.Sending.Get() },
		AddAttachment: func(a feature.Attachment) {
			m.AddAttachment(a)
		},
		AddAttachmentFor:     m.AddAttachmentFor,
		AddAttachmentForTab:  m.AddAttachmentForTab,
		Attachments:          m.Attachments.Get,
		RemoveAttachment:     m.RemoveAttachment,
		RemoveAttachmentsFor: m.RemoveAttachmentsFor,
		ClearAttachments:     m.ClearAttachments,
	}
}

var attachmentSeq atomic.Uint64
