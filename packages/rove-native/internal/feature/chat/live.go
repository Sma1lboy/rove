package chat

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type LiveView struct {
	Live          *bridge.LiveState
	TabID         string
	LiveErr       string
	AnswerPending bool
	AnswerKey     string
	AnswerErr     string
	ContextUsed   int
	ContextWindow int
}

func (m *Model) clearLive(s *session) {
	if s == nil {
		return
	}
	s.liveSeq++
	s.contextSeq++
	s.liveSubscribed = false
	s.liveTried = false
	s.live = nil
	s.liveAt = 0
	s.liveTabID = ""
	s.liveErr = ""
	s.askID = ""
	s.answerPending = false
	s.answerKey = ""
	s.answerAskID = ""
	s.answerErr = ""
	s.answerSeq++
	s.contextUsed = 0
	s.contextWindow = 0
	s.liveEntries = nil
	s.liveTextEntry = nil
	s.liveAskEntry = nil
	s.liveToolEntry = nil
	s.liveBusyEntry = nil
}

func (m *Model) stopLive(s *session, unsubscribe bool) {
	if s == nil {
		return
	}
	oldTab := s.liveTabID
	id := s.id
	m.clearLive(s)
	if unsubscribe && oldTab != "" && m.app.IsOpen() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = m.do(ctx, "live.unsubscribe", map[string]any{"taskId": id, "tabId": oldTab}, nil)
		}()
	}
}

func (m *Model) startLive(s *session) {
	if s == nil || s.id == "" || s.liveSubscribed || s.liveTried || !m.app.IsOpen() {
		return
	}
	s.liveTried = true
	s.liveSeq++
	seq := s.liveSeq
	id := s.id
	tab := s.tabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if tab == "" {
			var tabs bridge.TabsReply
			if err := m.do(ctx, "task.tabs", map[string]any{"taskId": id}, &tabs); err != nil {
				return
			}
			for _, t := range tabs.Tabs {
				if t.Kind == "engine" {
					tab = t.ID
					break
				}
			}
			if tab == "" {
				return
			}
		}
		var reply bridge.LiveSubscribeReply
		err := m.do(ctx, "live.subscribe", map[string]any{"taskId": id, "tabId": tab}, &reply)
		m.dispatch(func() { m.finishLiveStart(s, seq, tab, reply, err) })
	}()
}

func (m *Model) finishLiveStart(s *session, seq int, tab string, reply bridge.LiveSubscribeReply, err error) {
	if s == nil || seq != s.liveSeq {
		return
	}
	if err != nil {
		s.liveErr = kit.ErrorText(err)
		s.liveSubscribed = false
		m.publish(s)
		return
	}
	s.liveTabID = tab
	s.liveSubscribed = true
	s.liveErr = ""
	m.applyLiveState(s, reply.Live, reply.At)
	m.syncLiveEntries(s)
	m.syncEntries(s)
	m.publish(s)
	m.fetchContext(s)
}

func (m *Model) applyLiveState(s *session, live *bridge.LiveState, at int64) {
	newAsk := ""
	if live != nil && live.Ask != nil {
		newAsk = live.Ask.ID
	}
	if newAsk != s.askID {
		if m.isCurrent(s) && strings.TrimSpace(m.Draft.Peek()) != "" && !s.draftAskSet {
			s.draftAskID = m.currentAskID(s)
			s.draftAskSet = true
		}
		s.askID = newAsk
		s.answerPending = false
		s.answerKey = ""
		s.answerAskID = ""
		s.answerErr = ""
		s.answerSeq++
		s.questionMoved = false
		// A new question means what is waiting must not be typed into its menu.
		if newAsk != "" && s.liveTabID != "" && live != nil && (len(live.FollowUps) > 0 || len(s.stuck()) > 0) {
			m.liveControl("live.control", map[string]any{"taskId": s.id, "tabId": s.liveTabID, "op": "yield", "id": newAsk}, nil)
		}
	}
	s.live = live
	s.liveAt = at
}

func (m *Model) applyLiveUpdate(ev bridge.LiveUpdate) {
	if ev.TaskID == "" {
		return
	}
	s := m.sessions[chatKey(ev.TaskID, ev.TabID)]
	if s == nil && ev.TabID != "" {
		if legacy := m.sessions[ev.TaskID]; legacy != nil && (legacy.liveTabID == "" || legacy.liveTabID == ev.TabID) {
			s = legacy
		}
	}
	if s == nil {
		return
	}
	if s.liveTabID != "" && ev.TabID != "" && ev.TabID != s.liveTabID {
		return
	}
	if s.liveTabID == "" && ev.TabID != "" {
		s.liveTabID = ev.TabID
	}
	prevWorking := s.live != nil && (s.live.Working || s.live.Compacting)
	m.applyLiveState(s, ev.Live, ev.At)
	m.syncLiveEntries(s)
	m.syncEntries(s)
	m.publish(s)
	nowWorking := ev.Live != nil && (ev.Live.Working || ev.Live.Compacting)
	if s.liveTabID != "" && nowWorking != prevWorking {
		m.fetchContext(s)
	}
}

func (m *Model) fetchContext(s *session) {
	if s == nil || s.liveTabID == "" || s.id == "" {
		return
	}
	s.contextSeq++
	seq := s.contextSeq
	id := s.id
	tab := s.liveTabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		var reply bridge.ContextUsageReply
		if err := m.do(ctx, "context.usage", map[string]any{"taskId": id, "tabId": tab}, &reply); err != nil {
			return
		}
		if reply.Meter == nil {
			return
		}
		m.dispatch(func() {
			if seq != s.contextSeq || s.liveTabID != tab {
				return
			}
			s.contextUsed = reply.Meter.Used
			if reply.Meter.Window != nil {
				s.contextWindow = *reply.Meter.Window
			} else {
				s.contextWindow = 0
			}
			m.publish(s)
		})
	}()
}

func squashText(text string) string {
	return strings.Join(strings.Fields(text), "")
}

func (m *Model) liveTextFor(s *session) string {
	if s == nil || s.live == nil {
		return ""
	}
	settled := strings.TrimSpace(s.live.Settled)
	text := strings.TrimSpace(s.live.Text)
	combined := text
	if settled != "" {
		switch {
		case text == "":
			combined = settled
		case strings.HasPrefix(text, settled):
			combined = text
		default:
			combined = settled + "\n\n" + text
		}
	}
	// A bot with nothing to say types [quiet]; do not show it arriving.
	if combined == "" || strings.HasPrefix(combined, botQuiet) || strings.HasPrefix(botQuiet, combined) {
		return ""
	}
	needle := squashText(combined)
	for i := len(s.baseEntries) - 1; i >= 0; i-- {
		e := s.baseEntries[i]
		if e.Role != "assistant" {
			continue
		}
		last := squashText(e.Text.Peek())
		if last != "" && strings.Contains(last, needle) {
			return ""
		}
		break
	}
	return combined
}

func (m *Model) syncLiveEntries(s *session) {
	if s == nil {
		return
	}
	var list []*Entry
	if s.live != nil {
		if m.liveTextFor(s) != "" {
			if s.liveTextEntry == nil {
				s.liveTextEntry = newEntry("live:text", "live-text")
			}
			list = append(list, s.liveTextEntry)
		} else {
			s.liveTextEntry = nil
		}
		if s.live.Tool != "" && !(s.live.Ask != nil && s.live.Ask.Question) && !s.hasTool(s.live.ToolID) {
			if s.liveToolEntry == nil {
				s.liveToolEntry = newEntry("live:tool", "live-tool")
			}
			list = append(list, s.liveToolEntry)
		} else {
			s.liveToolEntry = nil
		}
		if s.live.Compacting {
			if s.liveBusyEntry == nil {
				s.liveBusyEntry = newEntry("live:compacting", "live-compacting")
			}
			list = append(list, s.liveBusyEntry)
		} else {
			s.liveBusyEntry = nil
		}
		if s.live.Ask != nil {
			key := "live:ask:" + s.live.Ask.ID
			if s.liveAskEntry == nil || s.liveAskEntry.Key != key {
				s.liveAskEntry = newEntry(key, "live-ask")
			}
			list = append(list, s.liveAskEntry)
		} else {
			s.liveAskEntry = nil
		}
	}
	s.liveEntries = list
}

func (s *session) hasTool(id string) bool {
	if id == "" {
		return false
	}
	for _, e := range s.baseEntries {
		for _, t := range e.Tools.Peek() {
			if t.CallID == id {
				return true
			}
		}
	}
	return false
}

func validAskKey(ask *bridge.LiveAsk, key string) bool {
	if ask == nil || key == "" {
		return false
	}
	if strings.HasPrefix(key, "step:") {
		i, err := strconv.Atoi(strings.TrimPrefix(key, "step:"))
		return err == nil && i >= 0 && i < len(ask.Steps)
	}
	for _, option := range ask.Options {
		if option.Key == key {
			return true
		}
	}
	if key == "deny" {
		for _, option := range ask.Options {
			if option.Key == "deny" {
				return false
			}
		}
		return true
	}
	return false
}

func (m *Model) AnswerAsk(askID, key string) {
	s := m.current()
	if s == nil || askID == "" || s.answerPending || s.live == nil || s.live.Ask == nil || s.live.Ask.ID != askID {
		return
	}
	tab := s.liveTabID
	if s.tabID != "" {
		tab = s.tabID
	}
	if tab == "" || !validAskKey(s.live.Ask, key) {
		return
	}
	s.answerPending = true
	s.answerKey = key
	s.answerAskID = askID
	s.answerErr = ""
	s.answerSeq++
	seq := s.answerSeq
	m.publish(s)
	id := s.id
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "live.control", map[string]any{
			"taskId": id, "tabId": tab, "op": "answer", "id": askID, "key": key,
		}, nil)
		m.dispatch(func() {
			if seq != s.answerSeq {
				return
			}
			if err != nil {
				s.answerPending = false
				s.answerKey = ""
				var api *bridge.APIError
				if errors.As(err, &api) && (api.Code == "NOT_FOUND" || api.Code == "QUESTION_CHANGED") {
					s.answerErr = i18n.T("chat.askNotOpen")
				} else {
					s.answerErr = kit.ErrorText(err)
				}
				kit.Toast(m.ctx, "", fmt.Sprintf(i18n.Peek("chat.askFailed"), s.answerErr))
			}
			m.publish(s)
		})
	}()
}

func (m *Model) currentAskID(s *session) string {
	if s == nil || s.live == nil || s.live.Ask == nil || !s.live.Ask.Question {
		return ""
	}
	return s.live.Ask.ID
}
