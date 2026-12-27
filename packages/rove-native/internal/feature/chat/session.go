package chat

import (
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
)

type session struct {
	id             string
	past           string
	tabID          string
	gen            int
	loaded         bool
	loading        bool
	subscribed     bool
	subscribing    bool
	subRetrying    bool
	subErr         string
	subSeq         int
	subAttempts    int
	cancelSub      func()
	terminal       []string
	detached       bool
	draftAskID     string
	draftAskSet    bool
	questionMoved  bool
	unsent         *unsentSend
	olderStalled   bool
	cursor         string
	transcript     *Transcript
	byIndex        map[int]*Entry
	baseEntries    []*Entry
	entries        []*Entry
	pending        []*Entry
	liveEntries    []*Entry
	screen         scrLive
	liveTextEntry  *Entry
	liveAskEntry   *Entry
	liveToolEntry  *Entry
	liveBusyEntry  *Entry
	live           *bridge.LiveState
	liveAt         int64
	liveTabID      string
	liveSubscribed bool
	liveTried      bool
	liveSeq        int
	liveErr        string
	askID          string
	answerPending  bool
	answerKey      string
	answerAskID    string
	answerErr      string
	answerSeq      int
	contextUsed    int
	contextWindow  int
	contextSeq     int
	status         Status
	errMsg         string
	older          string
	loadingOlder   bool
	movedAt        time.Time
	stuckCancel    func()
	startedOver    bool
	loadFails      int
	draft          string
	attachments    []feature.Attachment
	settle         *time.Timer
	cancelSettle   func()
	settleSeq      int
}

func chatKey(taskID, tabID string) string {
	if tabID == "" {
		return taskID
	}
	return taskID + "::" + tabID
}

func (s *session) key() string {
	if s == nil {
		return ""
	}
	return chatKey(s.id, s.tabID)
}

func (m *Model) migrateLegacy(taskID, key string) {
	if taskID == "" || key == taskID {
		return
	}
	if v, ok := m.restored.Drafts[taskID]; ok {
		if _, exists := m.restored.Drafts[key]; !exists {
			m.restored.Drafts[key] = v
		}
		delete(m.restored.Drafts, taskID)
	}
	if v, ok := m.restored.Attachments[taskID]; ok {
		if _, exists := m.restored.Attachments[key]; !exists {
			m.restored.Attachments[key] = append([]feature.Attachment(nil), v...)
		}
		delete(m.restored.Attachments, taskID)
	}
	if v, ok := m.restored.Outbox[taskID]; ok {
		if _, exists := m.restored.Outbox[key]; !exists {
			m.restored.Outbox[key] = append([]persistedUnsent(nil), v...)
		}
		delete(m.restored.Outbox, taskID)
	}
}

func (m *Model) sessionFor(taskID, tabID string) *session {
	if taskID == "" {
		return nil
	}
	key := chatKey(taskID, tabID)
	if s := m.sessions[key]; s != nil {
		return s
	}
	if tabID != "" {
		m.migrateLegacy(taskID, key)
	}
	s := &session{
		id:         taskID,
		tabID:      tabID,
		transcript: NewTranscript(),
		byIndex:    map[int]*Entry{},
	}
	m.restoreSessionState(s)
	m.sessions[key] = s
	if len(s.pending) > 0 {
		m.rebuild(s)
	}
	return s
}

func (m *Model) session(id string) *session {
	return m.sessionFor(id, "")
}

func (m *Model) sessionForTask(taskID string) *session {
	if taskID == "" {
		return nil
	}
	if taskID == m.taskID {
		return m.current()
	}
	if s := m.sessions[taskID]; s != nil {
		return s
	}
	return nil
}

func (m *Model) current() *session {
	if m.taskID == "" {
		return nil
	}
	return m.sessionFor(m.taskID, m.tabID)
}

func (m *Model) isCurrent(s *session) bool {
	if s != nil && s.past != "" {
		return s == m.past && s.id == m.taskID
	}
	return s != nil && s.id == m.taskID && s.tabID == m.tabID
}

func (m *Model) show(s *session) {
	if s == nil {
		m.Status.Set(StatusIdle)
		m.ErrMsg.Set("")
		m.Older.Set("")
		m.LoadingOlder.Set(false)
		m.OlderStalled.Set(false)
		m.OlderTop.Set(false)
		m.Draft.Set("")
		m.Attachments.Set(nil)
		m.Terminal.Set(nil)
		m.SubErr.Set("")
		m.SubRetrying.Set(false)
		m.Live.Set(LiveView{})
		m.QuestionMoved.Set(false)
		m.Entries.Set(nil)
		return
	}
	m.project(s, true)
}

func (m *Model) liveView(s *session) LiveView {
	return LiveView{
		Live:          s.live,
		TabID:         s.liveTabID,
		LiveErr:       s.liveErr,
		AnswerPending: s.answerPending,
		AnswerKey:     s.answerKey,
		AnswerErr:     s.answerErr,
		ContextUsed:   s.contextUsed,
		ContextWindow: s.contextWindow,
	}
}

func (m *Model) publish(s *session) {
	if !m.isCurrent(s) {
		return
	}
	m.project(s, false)
}

func (m *Model) project(s *session, draft bool) {
	view := m.shown()
	if view == nil || view.past == "" {
		view = s
	}
	if s.past != "" {
		s = m.current()
	}
	m.Past.Set(view.past != "")
	m.Status.Set(view.status)
	m.ErrMsg.Set(view.errMsg)
	m.Older.Set(view.older)
	m.LoadingOlder.Set(view.loadingOlder)
	m.OlderStalled.Set(view.olderStalled)
	if draft {
		m.Draft.Set(s.draft)
	}
	m.Attachments.Set(s.attachments)
	m.Terminal.Set(view.terminal)
	m.SubErr.Set(view.subErr)
	m.SubRetrying.Set(view.subRetrying)
	if view.past != "" {
		m.Live.Set(LiveView{})
	} else {
		m.Live.Set(m.liveView(s))
	}
	m.QuestionMoved.Set(s.questionMoved)
	m.Entries.Set(view.entries)
	if m.jump != nil {
		m.app.Post(m.stepJump)
	}
}

func (m *Model) Select(id string) {
	m.selectSession(id, "")
}

func (m *Model) SelectTab(taskID, tabID string) {
	m.selectSession(taskID, tabID)
}

func (m *Model) selectSession(taskID, tabID string) {
	if taskID == "" {
		tabID = ""
	}
	oldKey := chatKey(m.taskID, m.tabID)
	newKey := chatKey(taskID, tabID)
	if oldKey == newKey {
		if taskID != "" {
			s := m.sessionFor(taskID, tabID)
			s.detached = false
			m.ensureLoaded(s)
		}
		return
	}
	m.leavePastOnSwitch(taskID, tabID)
	if m.taskID != "" {
		m.saveDraft()
		if s := m.sessions[oldKey]; s != nil {
			m.stopSettle(s)
			for _, e := range s.byIndex {
				if !e.Done.Peek() {
					e.Done.Set(true)
				}
			}
			hadSub := s.subscribed || s.subscribing
			m.resetSubscribe(s)
			s.subErr = ""
			if hadSub && m.app.IsOpen() {
				go m.unsubscribe(s)
			}
			m.stopLive(s, true)
		}
	}
	m.taskID = taskID
	m.tabID = tabID
	if taskID == "" {
		m.show(nil)
		return
	}
	s := m.sessionFor(taskID, tabID)
	s.detached = false
	s.olderStalled = false
	if !s.loaded && !s.loading {
		s.status = StatusLoading
		s.errMsg = ""
	}
	m.show(s)
	m.takePrefill(s)
	m.ensureLoaded(s)
}

func (m *Model) ReleaseTab(taskID, tabID string) {
	s := m.sessions[chatKey(taskID, tabID)]
	if s == nil {
		return
	}
	s.detached = true
	if m.isCurrent(s) {
		s.draft = m.Draft.Peek()
		m.stopSettle(s)
	}
	hadSub := s.subscribed || s.subscribing
	m.resetSubscribe(s)
	s.subErr = ""
	if hadSub && m.app.IsOpen() {
		go m.unsubscribe(s)
	}
	m.stopLive(s, true)
}
