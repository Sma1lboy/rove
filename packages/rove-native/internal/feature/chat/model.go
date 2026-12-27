package chat

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	st "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const pageSize = 50

type Status int

const (
	StatusIdle Status = iota
	StatusLoading
	StatusReady
	StatusEmpty
	StatusError
	StatusTerminal
)

type unsentSend struct {
	prompt string
	once   string
}

type UnsentState struct {
	Pending   bool
	Failed    bool
	Uncertain bool
	Reason    string
}

type Entry struct {
	Key       string
	Index     int
	Role      string
	Timestamp string
	DayLabel  *ui.Signal[string]
	Text      *ui.Signal[string]
	Done      *ui.Signal[bool]
	Tools     *ui.Signal[[]Tool]
	Thought   *ui.Signal[string]
	Unsent    *ui.Signal[UnsentState]
	Pending   bool
	Failed    bool
	Uncertain bool
	Reason    string

	Prompt        string
	AskID         string
	Queued        bool
	Attachments   []feature.Attachment
	Ref           string
	ForkRef       *ui.Signal[string]
	Marker        string
	TokensBefore  *int
	NoticeKind    string
	NoticeStatus  string
	NoticeSummary string
	NoticeDetails string
	NoticeOpen    *ui.Signal[bool]
	afterIndex    int
	once          string
}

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
	liveTextEntry  *Entry
	liveAskEntry   *Entry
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
	sending        bool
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

type Model struct {
	app *state.App
	ctx *ui.Context

	registry  *feature.Registry
	sessions  map[string]*session
	taskID    string
	tabID     string
	nextCount int
	statePath string
	restored  persistedChat

	Entries       *ui.Signal[[]*Entry]
	Status        *ui.Signal[Status]
	ErrMsg        *ui.Signal[string]
	Older         *ui.Signal[string]
	LoadingOlder  *ui.Signal[bool]
	OlderStalled  *ui.Signal[bool]
	OlderTop      *ui.Signal[bool]
	Sending       *ui.Signal[bool]
	Draft         *ui.Signal[string]
	Attachments   *ui.Signal[[]feature.Attachment]
	Terminal      *ui.Signal[[]string]
	SubErr        *ui.Signal[string]
	SubRetrying   *ui.Signal[bool]
	Live          *ui.Signal[LiveView]
	QuestionMoved *ui.Signal[bool]
	Past          *ui.Signal[bool]
	past          *session
	pastTab       string
	jump          *pendingJump
	Forking       *ui.Signal[bool]
	Rewind        *rewindState
	themeGen      *ui.Signal[int]

	input      ui.Element
	editor     *ui.TextAreaElement
	post       func(func())
	request    func(ctx context.Context, op string, args any, out any) error
	md         markdown.Options
	sendOnce   func(taskID, text, once string) (bridge.SendReply, error)
	subBackoff []time.Duration
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func New(app *state.App) *Model {
	m := &Model{
		app:           app,
		sessions:      map[string]*session{},
		Entries:       ui.NewSignalFunc([]*Entry(nil), slices.Equal),
		Status:        ui.NewSignal(StatusIdle),
		ErrMsg:        ui.NewSignal(""),
		Older:         ui.NewSignal(""),
		LoadingOlder:  ui.NewSignal(false),
		OlderStalled:  ui.NewSignal(false),
		OlderTop:      ui.NewSignal(false),
		Sending:       ui.NewSignal(false),
		Draft:         ui.NewSignal(""),
		Attachments:   ui.NewSignalFunc([]feature.Attachment(nil), slices.Equal),
		Terminal:      ui.NewSignalFunc([]string(nil), slices.Equal),
		SubErr:        ui.NewSignal(""),
		SubRetrying:   ui.NewSignal(false),
		Live:          ui.NewSignal(LiveView{}),
		QuestionMoved: ui.NewSignal(false),
		Past:          ui.NewSignal(false),
		Forking:       ui.NewSignal(false),
		Rewind:        newRewindState(),
		themeGen:      ui.NewSignal(0),
		subBackoff:    []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second},
	}
	m.statePath = chatStatePath(app)
	m.restored = loadPersistedChat(m.statePath)
	m.md.CodeBlock = m.codeBlock
	m.installMarkdownBlocks()
	m.setMarkdownTheme()
	app.Client.On("transcript.update", func(raw json.RawMessage) {
		var ev bridge.TranscriptUpdate
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		m.dispatch(func() { m.applyUpdate(ev) })
	})
	app.Client.On("live.update", func(raw json.RawMessage) {
		var ev bridge.LiveUpdate
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		m.dispatch(func() { m.applyLiveUpdate(ev) })
	})
	app.Client.OnOpen(func() {
		m.dispatch(func() { m.reconnect() })
	})
	return m
}

func (m *Model) dispatch(fn func()) {
	if m.post != nil {
		m.post(fn)
		return
	}
	m.app.Post(fn)
}

func toolsEqual(a, b []Tool) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		x, y := a[i], b[i]
		if x.CallID != y.CallID || x.Name != y.Name || x.Summary != y.Summary ||
			x.Output != y.Output || x.Failed != y.Failed || x.Declined != y.Declined ||
			x.Running != y.Running || !bytes.Equal(x.Input, y.Input) {
			return false
		}
	}
	return true
}

func chatMarkdownTheme(p theme.Palettes, sz theme.TypeScale) *markdown.Theme {
	th := theme.MarkdownTheme(p.Light, p.Dark)
	body := sz.Body()
	meta := sz.Meta()
	th.FontSize = body
	th.LineHeight = 1.5
	th.CodeLineHeight = 1.45
	th.CodeSize = meta / body
	th.InlineCodeSize = meta / body
	th.InlineCodePadding = 4.0 / body
	th.Text = st.LightDark(p.Light.Ink, p.Dark.Ink)
	th.Strong = th.Text
	th.Muted = th.Text
	th.Link = st.LightDark(p.Light.Accent, p.Dark.Accent)
	th.QuoteText = st.LightDark(p.Light.Muted, p.Dark.Muted)
	th.QuoteBar = st.LightDark(p.Light.Line, p.Dark.Line)
	th.QuoteBarWidth = 2
	th.StrongWeight = st.Bold
	th.LinkWeight = 0
	th.LinkUnderline = true
	th.BlockSpacing = 8.0 / body
	th.ItemSpacing = 2.0 / body
	th.ListIndent = 24.0 / body
	th.TableBorder = st.LightDark(p.Light.Line, p.Dark.Line)
	th.TableHeader = st.LightDark(p.Light.Inset, p.Dark.Inset)
	th.TableCellPadding = [2]float32{8.0 / body, 2.0 / body}
	th.CodeBackground = st.LightDark(p.Light.Inset, p.Dark.Inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockPadding = 8.0 / body
	th.CodeBlockRadius = 6
	sizes := [6]float32{1.17, 1.17, 1, 0.83, 0.67, 0.67}
	for i := range th.Headings {
		th.Headings[i].Size = sizes[i]
		th.Headings[i].Weight = st.Semibold
		th.Headings[i].Color = th.Text
		th.Headings[i].Rule = false
		th.Headings[i].Top = 12.0 / body
		th.Headings[i].Bottom = 8.0 / body
	}
	ink := st.LightDark(p.Light.Ink, p.Dark.Ink)
	cc := &markdown.CodeColors{Text: ink}
	for i := range cc.Tokens {
		cc.Tokens[i] = markdown.TokenStyle{Color: ink}
	}
	th.CodeColors = cc
	return th
}

func (m *Model) setMarkdownTheme() {
	p := m.app.Palettes.Peek()
	m.md.Theme = chatMarkdownTheme(p, typeScale(m.app))
}

func (m *Model) applyPalettes(p theme.Palettes) {
	m.md.Theme = chatMarkdownTheme(p, typeScale(m.app))
	m.themeGen.Set(m.themeGen.Peek() + 1)
}

func (m *Model) after(d time.Duration, fn func()) func() {
	if m.ctx != nil {
		return m.ctx.After(d, func() { m.dispatch(fn) })
	}
	timer := time.AfterFunc(d, func() { m.dispatch(fn) })
	return func() { timer.Stop() }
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
		m.Sending.Set(false)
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
	m.Sending.Set(s.sending)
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
	m.ensureLoaded(s)
}

func (m *Model) focusInput() {
	if m.input.Valid() {
		m.input.Focus()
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

func (m *Model) unsubscribe(s *session) {
	if s == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	args := map[string]any{"taskId": s.id}
	if s.tabID != "" {
		args["tab"] = s.tabID
	}
	_ = m.do(ctx, "transcript.unsubscribe", args, nil)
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
	s.status = StatusLoading
	s.errMsg = ""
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
		s.status = StatusError
		s.errMsg = errorText(err)
		m.publish(s)
		return
	}
	m.applyReadTo(s, read)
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
	if read.Source == "terminal" {
		s.cursor = ""
		s.older = ""
		s.olderStalled = false
		s.terminal = tailOf(read.Terminal)
		s.status = StatusTerminal
		m.clearLive(s)
		m.rebuild(s)
		m.publish(s)
		if !s.detached {
			m.subscribe(s)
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
	maxIndex := s.transcript.MaxIndex()
	for _, p := range s.pending {
		if p.afterIndex < 0 {
			p.afterIndex = maxIndex
		}
	}
	if m.reconcilePending(s) {
		m.persistChat()
	}
	m.rebuild(s)
	m.publish(s)
	if !s.detached {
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

func (m *Model) resetSubscribe(s *session) {
	if s == nil {
		return
	}
	s.subSeq++
	if s.cancelSub != nil {
		s.cancelSub()
		s.cancelSub = nil
	}
	s.subscribed = false
	s.subscribing = false
	s.subRetrying = false
	s.subAttempts = 0
}

func (m *Model) subscribe(s *session) {
	if s == nil || s.id == "" || s.past != "" || s.subscribed || s.subscribing {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	s.subscribing = true
	m.publish(s)
	m.attemptSubscribe(s, s.subSeq)
}

func (m *Model) attemptSubscribe(s *session, seq int) {
	if s == nil || seq != s.subSeq || s.id == "" {
		return
	}
	id := s.id
	tab := s.tabID
	cursor := s.cursor
	go func() {
		args := map[string]any{"taskId": id}
		if tab != "" {
			args["tab"] = tab
		}
		if cursor != "" {
			args["cursor"] = cursor
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := m.do(ctx, "transcript.subscribe", args, nil)
		m.dispatch(func() { m.finishSubscribe(s, seq, err) })
	}()
}

func (m *Model) finishSubscribe(s *session, seq int, err error) {
	if s == nil || seq != s.subSeq {
		return
	}
	if err == nil {
		s.subscribing = false
		s.subscribed = true
		s.subRetrying = false
		s.subAttempts = 0
		s.subErr = ""
		s.cancelSub = nil
		m.publish(s)
		return
	}
	s.subscribed = false
	s.subErr = errorText(err)
	if permanentSubscribeError(err) || s.subAttempts >= len(m.subBackoff) {
		s.subscribing = false
		s.subRetrying = false
		m.publish(s)
		return
	}
	delay := m.subBackoff[s.subAttempts]
	s.subAttempts++
	s.subRetrying = true
	m.publish(s)
	s.cancelSub = m.after(delay, func() {
		s.cancelSub = nil
		if seq == s.subSeq {
			m.attemptSubscribe(s, seq)
		}
	})
}

func permanentSubscribeError(err error) bool {
	var api *bridge.APIError
	if !errors.As(err, &api) {
		return false
	}
	switch api.Code {
	case "TASK_NOT_FOUND", "NOT_FOUND", "FORBIDDEN", "BAD_ARGS", "UNKNOWN_OP", "UNKNOWN_MACHINE":
		return true
	}
	return false
}

func (m *Model) Resubscribe() {
	s := m.current()
	if s == nil || !s.loaded {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	m.publish(s)
	m.subscribe(s)
}

func (m *Model) reconnect() {
	s := m.current()
	if s == nil || s.detached {
		return
	}
	m.resetSubscribe(s)
	s.subErr = ""
	s.liveTried = false
	if s.loaded {
		m.publish(s)
		m.subscribe(s)
		m.startLive(s)
		return
	}
	if !s.loading {
		s.status = StatusLoading
		m.publish(s)
		m.startLoad(s)
	}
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
		s.liveErr = errorText(err)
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
	if combined == "" {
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
					s.answerErr = errorText(err)
				}
			}
			m.publish(s)
		})
	}()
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

func newEntry(key, role string) *Entry {
	return &Entry{
		Key:        key,
		Role:       role,
		DayLabel:   ui.NewSignal(""),
		Text:       ui.NewSignal(""),
		Done:       ui.NewSignal(true),
		Tools:      ui.NewSignalFunc([]Tool(nil), toolsEqual),
		Thought:    ui.NewSignal(""),
		Unsent:     ui.NewSignal(UnsentState{}),
		ForkRef:    ui.NewSignal(""),
		NoticeOpen: ui.NewSignal(false),
	}
}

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
	next := make(map[int]*Entry, len(raws))
	list := make([]*Entry, 0, len(raws)+len(s.pending))
	var changed *Entry
	for _, r := range raws {
		e := s.byIndex[r.Index]
		text, attachments := splitMediaRefs(r.Text)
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
	list = append(list, s.baseEntries...)
	list = append(list, s.pending...)
	list = append(list, s.liveEntries...)
	s.entries = list
	updateDayLabels(list)
	updateForkPoints(list)
}

func updateForkPoints(list []*Entry) {
	if len(list) == 0 {
		return
	}
	want := make([]string, len(list))
	turn := ""
	reply := -1
	for i, e := range list {
		if e.Ref != "" {
			if reply >= 0 && turn != "" {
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
	if reply >= 0 && turn != "" {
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

func (m *Model) currentAskID(s *session) string {
	if s == nil || s.live == nil || s.live.Ask == nil || !s.live.Ask.Question {
		return ""
	}
	return s.live.Ask.ID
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
	m.leavePast()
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

func (m *Model) sessionTitle(id string) string {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t.Name()
		}
	}
	return ""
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
				m.toast(i18n.Peek("chat.loadOlderFailed") + errorText(err))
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

func (m *Model) toast(msg string) {
	if m.ctx != nil {
		m.ctx.Toast(msg)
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

func (m *Model) composerHandle() feature.ComposerHandle {
	return feature.ComposerHandle{
		TaskID:       func() string { return m.taskID },
		TabID:        func() string { return m.tabID },
		Draft:        func() string { return m.Draft.Get() },
		DraftFor:     m.DraftFor,
		SetDraft:     m.SetDraft,
		SetDraftFor:  m.SetDraftFor,
		Insert:       m.InsertText,
		InsertFor:    m.InsertTextFor,
		InsertForTab: m.InsertTextForTab,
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

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func errorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	return err.Error()
}

var onceSeq atomic.Uint64

var attachmentSeq atomic.Uint64

func newOnce() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return "once-" + strconv.FormatUint(onceSeq.Add(1), 36)
}

type forkTaskReply struct {
	TaskID  string `json:"taskId"`
	TabID   string `json:"tabId"`
	Started bool   `json:"started"`
	Reason  string `json:"reason"`
}

func (m *Model) ForkEntry(e *Entry) {
	if e == nil || e.ForkRef == nil || m.Forking.Peek() {
		return
	}
	ref := e.ForkRef.Peek()
	if ref == "" {
		return
	}
	s := m.current()
	if s == nil {
		return
	}
	args := map[string]any{"taskId": m.taskID, "tabId": s.tabID, "message": ref}
	if e.Role == "assistant" {
		args["through"] = true
	}
	m.Forking.Set(true)
	m.chatToast(i18n.Peek("chat.forking"), "")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply forkTaskReply
		err := m.do(ctx, "chat.fork", args, &reply)
		m.app.Post(func() {
			m.Forking.Set(false)
			if err != nil {
				m.chatToast(fmt.Sprintf(i18n.Peek("chat.forkFailed"), err.Error()), "error")
				return
			}
			if !reply.Started {
				m.chatToast(fmt.Sprintf(i18n.Peek("chat.forkNotStarted"), reply.Reason), "error")
			}
			m.app.RefreshTasks()
			if reply.TaskID != "" {
				m.app.Select(reply.TaskID)
			}
		})
	}()
}

func (m *Model) chatToast(title, typ string) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: "chat-fork", Type: typ, Title: title})
}

func (e *Entry) copyMeta(r RawEntry) {
	e.Marker = r.Marker
	e.TokensBefore = r.TokensBefore
	e.NoticeKind = r.NoticeKind
	e.NoticeStatus = r.NoticeStatus
	e.NoticeSummary = r.NoticeSummary
	e.NoticeDetails = r.NoticeDetails
}
