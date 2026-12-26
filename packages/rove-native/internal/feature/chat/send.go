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

	"rove-native/internal/attach"
	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

type unsentSend struct {
	prompt string
	once   string
}

// outbound is one message on its way: what tab.send carries and what to do
// with the answer.
type outbound struct {
	p           *Entry
	text        string
	prompt      string
	attachments []feature.Attachment
	followUp    bool
	done        func(error)
}

const (
	questionHold = time.Second
	sendTimeout  = 120 * time.Second
	wakeWait     = 10 * time.Second
	wakePoll     = 400 * time.Millisecond
)

// promptWithFiles is rove-web's withRefs: one numbered line per attachment,
// labelled by kind, a blank line after the message.
func promptWithFiles(text string, attachments []feature.Attachment) string {
	if len(attachments) == 0 {
		return text
	}
	refs := make([]string, len(attachments))
	for i, a := range attachments {
		label := attach.Label(a.Path, i)
		if name, ok := map[string]string{"image": "images", "pdf": "pdf", "file": "files"}[a.Kind]; ok {
			label = fmt.Sprintf("%s[%d]", name, i)
		}
		refs[i] = label + ": " + a.Path
	}
	lines := strings.Join(refs, "\n")
	if strings.TrimSpace(text) == "" {
		return lines
	}
	return text + "\n\n" + lines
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
	if s == nil {
		return
	}
	text := strings.TrimSpace(m.Draft.Peek())
	prompt, attachments := m.promptFor(s, text)
	if strings.TrimSpace(prompt) == "" {
		return
	}
	// A press right after "a new question came up" is the one that raced it.
	if time.Since(s.movedAt) < questionHold {
		return
	}
	if askID := m.currentAskID(s); askID != "" {
		if !s.draftAskSet {
			s.draftAskID = askID
			s.draftAskSet = true
		}
		if s.draftAskID != askID {
			s.draftAskID = askID
			s.questionMoved = true
			s.movedAt = time.Now()
			m.publish(s)
			return
		}
	}
	s.questionMoved = false
	s.draftAskID = ""
	s.draftAskSet = false
	s.draft = ""
	s.attachments = nil
	if m.isCurrent(s) {
		m.Draft.Set("")
		m.Attachments.Set(nil)
	}
	m.post1(s, text, prompt, attachments, queued, nil)
}

// SendText sends text to a session through the same outbox as the composer. done
// runs on the UI thread, with an error when the message was neither delivered
// nor queued. Nothing is retried. Call it on the UI thread.
func (m *Model) SendText(taskID, tabID, text string, done func(error)) {
	var s *session
	if taskID == m.taskID && (tabID == "" || tabID == m.tabID) {
		s = m.current()
	} else {
		s = m.sessionFor(taskID, tabID)
	}
	if s == nil || strings.TrimSpace(text) == "" {
		if done != nil {
			done(errors.New("nothing to send"))
		}
		return
	}
	m.post1(s, text, text, nil, false, done)
}

// post1 puts a new bubble in the outbox and sends it.
func (m *Model) post1(s *session, text, prompt string, attachments []feature.Attachment, queued bool, done func(error)) {
	once := newOnce()
	if s.unsent != nil && s.unsent.prompt == prompt {
		once = s.unsent.once
		s.unsent = nil
	}
	m.dropFailedForPrompt(s, prompt)
	display := text
	if display == "" {
		display = prompt
	}
	m.nextCount++
	p := newEntry("p:"+strconv.Itoa(m.nextCount), "user")
	p.Text.Set(display)
	p.Pending = true
	p.afterIndex = s.transcript.MaxIndex()
	p.at = time.Now().UnixMilli()
	p.once = once
	p.Prompt = prompt
	if s.live != nil {
		p.AskID, p.hasAsk = m.currentAskID(s), true
	}
	p.Queued = queued
	p.waits = !queued && s.live != nil && s.live.Working && s.live.Ask == nil
	p.Attachments = attachments
	s.pending = append(s.pending, p)
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
	m.launchSend(s, outbound{p: p, text: text, prompt: prompt, attachments: attachments, followUp: p.waits && m.chatsAsBot(s.id), done: done})
}

func (m *Model) launchSend(s *session, o outbound) {
	if !m.app.IsOpen() {
		m.finishSend(s, o, o.p.once, false, bridge.SendReply{}, &bridge.APIError{Code: "NOT_CONNECTED", Message: i18n.T("chat.offline")})
		return
	}
	id := s.id
	tabID := s.tabID
	if tabID == "" {
		tabID = s.liveTabID
	}
	args := map[string]any{"taskId": id, "prompt": o.prompt, "once": o.p.once}
	if o.p.hasAsk {
		args["ask"] = o.p.AskID
	} else {
		args["aside"] = true
	}
	if o.p.Queued {
		args["queue"] = true
	}
	once := o.p.once
	row, known := m.taskRow(id)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), sendTimeout)
		defer cancel()
		var reply bridge.SendReply
		woke, err := m.wake(ctx, id, tabID, row, known)
		if err == nil {
			if tabID != "" {
				args["tabId"] = tabID
				if o.followUp {
					args["followUp"] = true
				}
			}
			err = m.do(ctx, "tab.send", args, &reply)
		}
		m.dispatch(func() { m.finishSend(s, o, once, woke, reply, err) })
	}()
}

// wake brings a resting session back before a message goes to it: archived,
// worktree removed, or an engine that has exited. Runs off the UI thread.
func (m *Model) wake(ctx context.Context, taskID, tabID string, row bridge.TaskRow, known bool) (bool, error) {
	woke := false
	if known && row.Archived {
		woke = true
		if err := m.do(ctx, "task.archive", map[string]any{"taskId": taskID, "archived": false}, nil); err != nil {
			return woke, err
		}
	}
	if known && row.WorktreeRemoved && row.Machine == nil {
		woke = true
		if err := m.do(ctx, "task.ensureWorktree", map[string]any{"taskId": taskID}, nil); err != nil {
			return woke, err
		}
	}
	if tabID == "" {
		return woke, nil
	}
	if !woke && !m.engineExited(ctx, taskID, tabID) {
		return false, nil
	}
	if err := m.do(ctx, "term.revive", map[string]any{"taskId": taskID, "tabId": tabID, "restartExited": true}, nil); err != nil {
		return true, err
	}
	for until := time.Now().Add(wakeWait); time.Now().Before(until); {
		var tabs bridge.TabsReply
		if m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &tabs) == nil {
			for _, t := range tabs.Tabs {
				if t.ID == tabID && t.EngineAlive != nil && *t.EngineAlive {
					return true, nil
				}
			}
		}
		select {
		case <-ctx.Done():
			return true, ctx.Err()
		case <-time.After(wakePoll):
		}
	}
	return true, nil
}

// engineExited is true only when the tab is known to have no engine; "could
// not look" is not exited.
func (m *Model) engineExited(ctx context.Context, taskID, tabID string) bool {
	var tabs bridge.TabsReply
	if m.do(ctx, "task.tabs", map[string]any{"taskId": taskID}, &tabs) != nil {
		return false
	}
	for _, t := range tabs.Tabs {
		if t.ID == tabID {
			return t.Kind == "engine" && t.EngineAlive != nil && !*t.EngineAlive
		}
	}
	return false
}

func (m *Model) taskRow(id string) (bridge.TaskRow, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func (m *Model) chatsAsBot(taskID string) bool {
	t, ok := m.taskRow(taskID)
	return ok && (t.Connector == "bot" || t.Connector == "bot-chat")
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
	m.mergeAttachments(s, attachments)
	m.syncDraftAsk(s, restored)
	if m.isCurrent(s) {
		m.Draft.Set(restored)
		m.Attachments.Set(s.attachments)
		m.syncDraftAskSignal(s)
	}
}

func (m *Model) finishSend(s *session, o outbound, once string, woke bool, reply bridge.SendReply, err error) {
	p := o.p
	done := func(e error) {
		if o.done != nil {
			o.done(e)
		}
	}
	accepted := err == nil && (reply.Delivered || reply.Queued || reply.FollowUp != "")
	idx := -1
	for i, q := range s.pending {
		if q == p {
			idx = i
			break
		}
	}
	if accepted {
		if s.unsent != nil && s.unsent.once == once {
			s.unsent = nil
		}
		if idx >= 0 {
			switch {
			case reply.FollowUp != "":
				p.followUp, p.waits = reply.FollowUp, true
			case reply.Queued:
				s.pending = append(s.pending[:idx], s.pending[idx+1:]...)
			}
			p.Pending, p.delivered, p.once = false, true, ""
			p.Failed, p.Uncertain = false, false
			p.cleared = isClear(p.Prompt)
			if reply.Delivered && p.Queued {
				p.sending = true
				p.Unsent.Set(UnsentState{Pending: true})
			}
			m.reconcilePending(s)
		}
		m.rebuild(s)
		m.publish(s)
		m.persistChat()
		done(nil)
		return
	}
	var api *bridge.APIError
	if !errors.As(err, &api) {
		api = nil
	}
	reason := ""
	if err != nil {
		reason = sendErrorReason(err)
	} else if reply.Reason != "" {
		reason = fmt.Sprintf(i18n.Peek("chat.notSent"), reply.Reason)
	} else {
		reason = i18n.Peek("chat.notArrived")
	}
	failed := errors.New(reason)
	if idx < 0 {
		// The transcript already showed it, or the owner took it back.
		if s.unsent != nil && s.unsent.once == once {
			s.unsent = nil
		}
		m.publish(s)
		done(failed)
		return
	}
	uncertain := err != nil && uncertainSendError(err)
	changed := api != nil && api.Code == "QUESTION_CHANGED"
	if changed || (woke && !uncertain) {
		s.pending = append(s.pending[:idx], s.pending[idx+1:]...)
		m.restoreFailedDraft(s, o.text, o.attachments)
		if changed {
			s.draftAskID, s.draftAskSet = m.currentAskID(s), true
			s.questionMoved, s.movedAt = true, time.Now()
		} else {
			m.toast(reason)
		}
		m.rebuild(s)
		m.publish(s)
		m.persistChat()
		done(failed)
		return
	}
	next := ""
	if uncertain {
		next = once
		if api != nil && api.Spent {
			next = newOnce()
		}
		s.unsent = &unsentSend{prompt: o.prompt, once: next}
	}
	p.Pending, p.sending = false, false
	p.Failed = true
	p.Uncertain = uncertain
	p.Reason = reason
	p.once = next
	p.Unsent.Set(UnsentState{Failed: true, Uncertain: uncertain, Reason: reason})
	m.rebuild(s)
	m.publish(s)
	m.persistChat()
	done(failed)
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
	return errorText(err)
}

var onceSeq atomic.Uint64

func newOnce() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return "once-" + strconv.FormatUint(onceSeq.Add(1), 36)
}
