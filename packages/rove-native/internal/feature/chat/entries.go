package chat

import (
	"rove-native/internal/feature/chat/rich"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/feature"
)

func entryFrom(r RawEntry, text string, attachments []feature.Attachment) *Entry {
	e := newEntry("t:"+strconv.Itoa(r.Index), r.Role)
	e.Index = r.Index
	e.Timestamp = r.Timestamp
	e.Ref = r.Ref
	e.copyMeta(r)
	e.Text.Set(text)
	e.Attachments = attachments
	e.Tools.Set(r.Tools)
	e.Thought.Set(r.Thought)
	return e
}

func (m *Model) rebuild(s *session) {
	raws := s.transcript.Entries()
	if m.chatsAsBot(s.id) {
		raws = quietFilter(raws)
	}
	next := make(map[int]*Entry, len(raws))
	list := make([]*Entry, 0, len(raws)+len(s.pending))
	var changed *Entry
	for _, r := range raws {
		e := s.byIndex[r.Index]
		text, attachments := rich.SplitRefs(r.Text)
		if e == nil {
			e = entryFrom(r, text, attachments)
		} else {
			if e.Role != r.Role {
				e.Role = r.Role
			}
			e.Timestamp = r.Timestamp
			e.Ref = r.Ref
			e.copyMeta(r)
			e.Attachments = attachments
			if e.Text.Peek() != text {
				e.Text.Set(text)
				changed = e
			}
			if !toolsEqual(e.Tools.Peek(), r.Tools) {
				e.Tools.Set(r.Tools)
			}
			if e.Thought.Peek() != r.Thought {
				e.Thought.Set(r.Thought)
			}
		}
		next[r.Index] = e
		list = append(list, e)
	}
	s.byIndex = next
	s.baseEntries = list
	if changed != nil && len(list) > 0 && changed == list[len(list)-1] && changed.Role == "assistant" {
		changed.Done.Set(false)
		m.armSettle(s, changed)
	}
	m.syncLiveEntries(s)
	m.syncEntries(s)
}

func (m *Model) syncEntries(s *session) {
	list := make([]*Entry, 0, len(s.baseEntries)+len(s.pending)+len(s.liveEntries))
	view, screen := s.screenView()
	from := -1
	if screen && view.live() {
		from, _ = scrTail(s.baseEntries, view.Blocks, view.Protocol == "codex")
	}
	for _, e := range s.baseEntries {
		if from < 0 || e.Index < from {
			list = append(list, e)
		}
	}
	for _, p := range s.pending {
		if p.Failed || p.sending || !p.waits {
			list = append(list, p)
		}
	}
	list = append(list, s.liveEntries...)
	if screen {
		list = append(list, s.screen.entry)
	}
	s.entries = list
	updateDayLabels(list)
	updateForkPoints(list, s.live != nil && s.live.Working)
	m.armStuck(s)
}

func updateForkPoints(list []*Entry, live bool) {
	if len(list) == 0 {
		return
	}
	want := make([]string, len(list))
	turn := ""
	reply := -1
	for i, e := range list {
		if e.Ref != "" {
			if reply >= 0 && turn != "" && !strings.HasPrefix(turn, "@") {
				want[reply] = turn
			}
			turn = e.Ref
			want[i] = e.Ref
			reply = -1
			continue
		}
		if e.Role == "assistant" && e.Text.Peek() != "" {
			reply = i
		}
	}
	// The last reply of a running turn has no fork point yet.
	if !live && reply >= 0 && turn != "" && !strings.HasPrefix(turn, "@") {
		want[reply] = turn
	}
	for i, e := range list {
		if e.ForkRef != nil && e.ForkRef.Peek() != want[i] {
			e.ForkRef.Set(want[i])
		}
	}
}

func (m *Model) armSettle(s *session, e *Entry) {
	m.stopSettle(s)
	gen := s.gen
	seq := s.settleSeq
	finish := func() {
		if gen != s.gen || seq != s.settleSeq {
			return
		}
		if s.byIndex[e.Index] == e {
			e.Done.Set(true)
		}
	}
	if m.ctx != nil {
		s.cancelSettle = m.ctx.After(450*time.Millisecond, func() { m.dispatch(finish) })
		return
	}
	s.settle = time.AfterFunc(450*time.Millisecond, func() { m.dispatch(finish) })
}

func (m *Model) stopSettle(s *session) {
	if s == nil {
		return
	}
	s.settleSeq++
	if s.settle != nil {
		s.settle.Stop()
		s.settle = nil
	}
	if s.cancelSettle != nil {
		s.cancelSettle()
		s.cancelSettle = nil
	}
}
