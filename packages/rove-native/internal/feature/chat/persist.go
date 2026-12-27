package chat

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const chatStateVersion = 1

type persistedUnsent struct {
	Key         string               `json:"key"`
	Text        string               `json:"text"`
	Prompt      string               `json:"prompt,omitempty"`
	Attachments []feature.Attachment `json:"attachments,omitempty"`
	Queued      bool                 `json:"queued,omitempty"`
	AskID       string               `json:"ask,omitempty"`
	HasAsk      bool                 `json:"hasAsk,omitempty"`
	At          int64                `json:"at,omitempty"`
	Waits       bool                 `json:"waits,omitempty"`
	Once        string               `json:"once,omitempty"`
	Pending     bool                 `json:"pending,omitempty"`
	Failed      bool                 `json:"failed,omitempty"`
	Uncertain   bool                 `json:"uncertain,omitempty"`
	Reason      string               `json:"reason,omitempty"`
	AfterIndex  int                  `json:"afterIndex"`
}

type persistedChat struct {
	Version     int                             `json:"version"`
	Drafts      map[string]string               `json:"drafts,omitempty"`
	Attachments map[string][]feature.Attachment `json:"attachments,omitempty"`
	Outbox      map[string][]persistedUnsent    `json:"outbox,omitempty"`
}

var chatStateMu sync.Mutex

func chatStatePath(app *state.App) string {
	if app == nil || app.StateDir == "" {
		return ""
	}
	return filepath.Join(app.StateDir, "chat-state.json")
}

func newPersistedChat() persistedChat {
	return persistedChat{
		Version:     chatStateVersion,
		Drafts:      map[string]string{},
		Attachments: map[string][]feature.Attachment{},
		Outbox:      map[string][]persistedUnsent{},
	}
}

func loadPersistedChat(path string) persistedChat {
	out := newPersistedChat()
	if path == "" {
		return out
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	var saved persistedChat
	if json.Unmarshal(data, &saved) != nil || saved.Version != chatStateVersion {
		return out
	}
	if saved.Drafts != nil {
		out.Drafts = saved.Drafts
	}
	if saved.Attachments != nil {
		out.Attachments = saved.Attachments
	}
	if saved.Outbox != nil {
		out.Outbox = saved.Outbox
	}
	return out
}

func (m *Model) restoreSessionState(s *session) {
	key := s.key()
	if draft, ok := m.restored.Drafts[key]; ok {
		s.draft = draft
	}
	if list, ok := m.restored.Attachments[key]; ok {
		for _, a := range list {
			if a.Path != "" {
				s.attachments = append(s.attachments, a)
			}
		}
	}
	for _, saved := range m.restored.Outbox[key] {
		key := m.restoredKey(s, saved.Key)
		e := newEntry(key, "user")
		e.Text.Set(saved.Text)
		e.Prompt = saved.Prompt
		if e.Prompt == "" {
			e.Prompt = saved.Text
		}
		e.Queued = saved.Queued
		e.AskID = saved.AskID
		e.hasAsk = saved.HasAsk || saved.AskID != ""
		e.at = saved.At
		e.waits = saved.Waits
		e.Attachments = append([]feature.Attachment(nil), saved.Attachments...)
		e.afterIndex = saved.AfterIndex
		e.once = saved.Once
		switch {
		case saved.Pending || saved.Once != "":
			e.Failed = true
			e.Uncertain = true
			e.Unsent.Set(UnsentState{Failed: true, Uncertain: true})
			if e.once != "" && s.unsent == nil {
				s.unsent = &unsentSend{prompt: e.Prompt, once: e.once}
			}
		case saved.Failed:
			e.Failed = true
			e.Uncertain = saved.Uncertain
			e.Reason = saved.Reason
			if e.Reason == "" && !e.Uncertain {
				e.Reason = i18n.T("chat.notArrived")
			}
			e.Unsent.Set(UnsentState{Failed: true, Uncertain: e.Uncertain, Reason: e.Reason})
			if e.Uncertain && e.once != "" && s.unsent == nil {
				s.unsent = &unsentSend{prompt: e.Prompt, once: e.once}
			}
		default:
			e.Failed = true
			e.Reason = i18n.T("chat.notArrived")
			e.once = ""
			e.Unsent.Set(UnsentState{Failed: true, Reason: e.Reason})
		}
		s.pending = append(s.pending, e)
	}
}

func (m *Model) restoredKey(s *session, key string) string {
	if strings.HasPrefix(key, "p:") {
		if n, err := strconv.Atoi(strings.TrimPrefix(key, "p:")); err == nil && n > m.nextCount {
			m.nextCount = n
		}
	}
	if key == "" {
		m.nextCount++
		return "p:" + strconv.Itoa(m.nextCount)
	}
	for _, p := range s.pending {
		if p.Key == key {
			m.nextCount++
			return "p:" + strconv.Itoa(m.nextCount)
		}
	}
	return key
}

func (m *Model) snapshotChat() persistedChat {
	snap := newPersistedChat()
	for id, text := range m.restored.Drafts {
		if text != "" {
			snap.Drafts[id] = text
		}
	}
	for id, list := range m.restored.Attachments {
		if len(list) > 0 {
			snap.Attachments[id] = append([]feature.Attachment(nil), list...)
		}
	}
	for id, list := range m.restored.Outbox {
		if len(list) > 0 {
			snap.Outbox[id] = append([]persistedUnsent(nil), list...)
		}
	}
	for _, s := range m.sessions {
		key := s.key()
		draft := s.draft
		attachments := s.attachments
		if m.isCurrent(s) {
			draft = m.Draft.Peek()
			attachments = m.Attachments.Peek()
		}
		delete(snap.Drafts, key)
		if key != s.id {
			delete(snap.Drafts, s.id)
		}
		if draft != "" {
			snap.Drafts[key] = draft
		}
		delete(snap.Attachments, key)
		if key != s.id {
			delete(snap.Attachments, s.id)
		}
		keptAttachments := make([]feature.Attachment, 0, len(attachments))
		for _, a := range attachments {
			if a.Path != "" {
				keptAttachments = append(keptAttachments, a)
			}
		}
		if len(keptAttachments) > 0 {
			snap.Attachments[key] = keptAttachments
		}
		delete(snap.Outbox, key)
		if key != s.id {
			delete(snap.Outbox, s.id)
		}
		if len(s.pending) > 0 {
			list := make([]persistedUnsent, 0, len(s.pending))
			for _, p := range s.pending {
				// Delivered ones are the server's now; kept, a restart would call them lost.
				if p.delivered {
					continue
				}
				list = append(list, persistedUnsent{
					Key:         p.Key,
					Text:        p.Text.Peek(),
					Prompt:      p.Prompt,
					Attachments: append([]feature.Attachment(nil), p.Attachments...),
					Queued:      p.Queued,
					AskID:       p.AskID,
					HasAsk:      p.hasAsk,
					At:          p.at,
					Waits:       p.waits,
					Once:        p.once,
					Pending:     p.Pending,
					Failed:      p.Failed,
					Uncertain:   p.Uncertain,
					Reason:      p.Reason,
					AfterIndex:  p.afterIndex,
				})
			}
			if len(list) > 0 {
				snap.Outbox[key] = list
			}
		}
	}
	return snap
}

func (m *Model) persistChat() {
	if m.statePath == "" {
		return
	}
	data, err := json.Marshal(m.snapshotChat())
	if err != nil {
		return
	}
	chatStateMu.Lock()
	defer chatStateMu.Unlock()
	if err := os.MkdirAll(filepath.Dir(m.statePath), 0o755); err != nil {
		log.Printf("[rove-native] chat state dir: %v", err)
		return
	}
	tmp := m.statePath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		log.Printf("[rove-native] chat state save: %v", err)
		return
	}
	if err := os.Rename(tmp, m.statePath); err != nil {
		log.Printf("[rove-native] chat state save: %v", err)
	}
}
