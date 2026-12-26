package chat

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

type unsentSend struct {
	prompt string
	once   string
}

func promptWithFiles(text string, attachments []feature.Attachment) string {
	if len(attachments) == 0 {
		return text
	}
	var b strings.Builder
	b.WriteString(text)
	for i, a := range attachments {
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		fmt.Fprintf(&b, "files[%d]: %s", i, a.Path)
	}
	return b.String()
}

func (m *Model) promptFor(s *session, text string) (prompt string, attachments []feature.Attachment) {
	attachments = append([]feature.Attachment(nil), s.attachments...)
	return promptWithFiles(text, attachments), attachments
}

func (m *Model) dropFailedForPrompt(s *session, prompt string) {
	keep := s.pending[:0]
	for _, q := range s.pending {
		if q.Failed && !q.Pending && q.Prompt == prompt {
			continue
		}
		keep = append(keep, q)
	}
	s.pending = keep
}

func (m *Model) Send() {
	m.send(false)
}

func (m *Model) send(queued bool) {
	s := m.current()
	if s == nil || s.sending {
		return
	}
	text := strings.TrimSpace(m.Draft.Peek())
	prompt, attachments := m.promptFor(s, text)
	if strings.TrimSpace(prompt) == "" {
		return
	}
	askID := m.currentAskID(s)
	if askID != "" {
		if !s.draftAskSet {
			s.draftAskID = askID
			s.draftAskSet = true
		}
		if s.draftAskID != askID {
			s.draftAskID = askID
			s.questionMoved = true
			m.publish(s)
			return
		}
	}
	s.questionMoved = false
	once := newOnce()
	if s.unsent != nil && s.unsent.prompt == prompt {
		once = s.unsent.once
	} else {
		s.unsent = nil
	}
	m.dropFailedForPrompt(s, prompt)
	s.draftAskID = ""
	s.draftAskSet = false
	s.draft = ""
	s.sending = true
	s.attachments = nil
	if m.isCurrent(s) {
		m.Draft.Set("")
		m.Attachments.Set(nil)
	}
	display := text
	if display == "" {
		display = prompt
	}
	m.nextCount++
	p := newEntry("p:"+strconv.Itoa(m.nextCount), "user")
	p.Text.Set(display)
	p.Pending = true
	p.afterIndex = s.transcript.MaxIndex()
	p.once = once
	p.Prompt = prompt
	p.AskID = askID
	p.Queued = queued
	p.Attachments = attachments
	p.Unsent.Set(UnsentState{Pending: true})
	s.pending = append(s.pending, p)
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
	if !m.app.IsOpen() {
		m.finishSend(s, p, text, prompt, once, attachments, bridge.SendReply{}, &bridge.APIError{Code: "NOT_CONNECTED", Message: i18n.T("chat.offline")})
		return
	}
	m.launchSend(s, p, text, prompt, once, attachments)
}

func (m *Model) launchSend(s *session, p *Entry, text, prompt, once string, attachments []feature.Attachment) {
	id := s.id
	askID := p.AskID
	tabID := s.tabID
	if tabID == "" {
		tabID = s.liveTabID
	}
	queued := p.Queued
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		var reply bridge.SendReply
		var err error
		if m.sendOnce != nil {
			reply, err = m.sendOnce(id, prompt, once)
		} else {
			args := map[string]any{"taskId": id, "prompt": prompt, "once": once}
			if tabID != "" {
				args["tabId"] = tabID
			}
			if queued {
				args["queue"] = true
			}
			if askID != "" {
				args["ask"] = askID
			}
			err = m.do(ctx, "tab.send", args, &reply)
		}
		m.dispatch(func() { m.finishSend(s, p, text, prompt, once, attachments, reply, err) })
	}()
}

func restoreDraft(live, text string) string {
	trimmed := strings.TrimRightFunc(live, func(r rune) bool {
		return r == ' ' || r == '\t' || r == '\r' || r == '\n'
	})
	if trimmed == "" {
		return text
	}
	return trimmed + "\n" + text
}

func uncertainSendError(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "UNCONFIRMED":
			return true
		case "NOT_CONNECTED":
			return api.Sent
		}
		return false
	}
	return errors.Is(err, context.DeadlineExceeded)
}

func (m *Model) mergeAttachments(s *session, attachments []feature.Attachment) {
	if len(attachments) == 0 {
		return
	}
	merged := append([]feature.Attachment(nil), s.attachments...)
	for _, a := range attachments {
		seen := false
		for _, b := range merged {
			if b.Path == a.Path {
				seen = true
				break
			}
		}
		if !seen {
			merged = append(merged, a)
		}
	}
	s.attachments = merged
}

func (m *Model) restoreFailedDraft(s *session, text string, attachments []feature.Attachment) {
	live := s.draft
	if m.isCurrent(s) {
		live = m.Draft.Peek()
	}
	restored := restoreDraft(live, text)
	s.draft = restored
	m.syncDraftAsk(s, restored)
	if m.isCurrent(s) {
		m.Draft.Set(restored)
		m.syncDraftAskSignal(s)
	}
	m.mergeAttachments(s, attachments)
}

func (m *Model) finishSend(s *session, p *Entry, text, prompt, once string, attachments []feature.Attachment, reply bridge.SendReply, err error) {
	s.sending = false
	if err == nil && (reply.Delivered || reply.Queued) {
		s.unsent = nil
		if reply.Queued {
			keep := s.pending[:0]
			for _, q := range s.pending {
				if q != p {
					keep = append(keep, q)
				}
			}
			s.pending = keep
			m.rebuild(s)
		}
		m.publish(s)
		m.persistChat()
		return
	}
	idx := -1
	for i, q := range s.pending {
		if q == p {
			idx = i
			break
		}
	}
	if idx < 0 {
		if s.unsent != nil && s.unsent.once == once {
			s.unsent = nil
		}
		m.publish(s)
		return
	}
	var api *bridge.APIError
	if err != nil && errors.As(err, &api) && api.Code == "QUESTION_CHANGED" {
		s.pending = append(s.pending[:idx], s.pending[idx+1:]...)
		s.unsent = nil
		m.restoreFailedDraft(s, text, attachments)
		m.rebuild(s)
		m.publish(s)
		m.persistChat()
		return
	}
	uncertain := err != nil && uncertainSendError(err)
	reason := ""
	if err != nil {
		reason = sendErrorReason(err)
	} else {
		reason = reply.Reason
		if reason == "" {
			reason = i18n.Peek("chat.notArrived")
		} else {
			reason = fmt.Sprintf(i18n.Peek("chat.notSent"), reason)
		}
	}
	nextOnce := ""
	if uncertain {
		nextOnce = once
		if errors.As(err, &api) && api.Spent {
			nextOnce = newOnce()
		}
		s.unsent = &unsentSend{prompt: prompt, once: nextOnce}
	} else {
		s.unsent = nil
	}
	p.Pending = false
	p.Failed = true
	p.Uncertain = uncertain
	p.Reason = reason
	p.once = nextOnce
	p.Unsent.Set(UnsentState{Failed: true, Uncertain: uncertain, Reason: reason})
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
}

func sendErrorReason(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "UNKNOWN_OP":
			return i18n.Peek("chat.oldBridge")
		case "AWAITING_PERMISSION":
			return i18n.Peek("chat.atMenu")
		case "TAB_NOT_FOUND", "ENGINE_NOT_RUNNING", "NO_ENGINE_TAB":
			return i18n.Peek("chat.composerNoEngine")
		case "TYPED_NOT_SENT":
			return i18n.Peek("chat.composerTyped")
		case "QUESTION_CHANGED":
			return i18n.Peek("chat.questionChanged")
		}
	}
	return i18n.Peek("chat.notArrived")
}

var onceSeq atomic.Uint64

func newOnce() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return "once-" + strconv.FormatUint(onceSeq.Add(1), 36)
}
