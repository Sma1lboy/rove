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
)

type Entry struct {
	Key     string
	Index   int
	Role    string
	Text    *ui.Signal[string]
	Done    *ui.Signal[bool]
	Tools   *ui.Signal[[]Tool]
	Pending bool

	afterIndex int
}

type session struct {
	id           string
	gen          int
	loaded       bool
	loading      bool
	subscribed   bool
	cursor       string
	transcript   *Transcript
	byIndex      map[int]*Entry
	entries      []*Entry
	pending      []*Entry
	status       Status
	errMsg       string
	older        string
	loadingOlder bool
	sending      bool
	draft        string
	attachments  []feature.Attachment
	settle       *time.Timer
	cancelSettle func()
	settleSeq    int
}

type Model struct {
	app *state.App
	ctx *ui.Context

	registry  *feature.Registry
	sessions  map[string]*session
	taskID    string
	nextCount int

	Entries      *ui.Signal[[]*Entry]
	Status       *ui.Signal[Status]
	ErrMsg       *ui.Signal[string]
	Older        *ui.Signal[string]
	LoadingOlder *ui.Signal[bool]
	Sending      *ui.Signal[bool]
	Draft        *ui.Signal[string]
	Attachments  *ui.Signal[[]feature.Attachment]

	input    ui.Element
	editor   *ui.TextAreaElement
	post     func(func())
	request  func(ctx context.Context, op string, args any, out any) error
	md       markdown.Options
	sendOnce func(taskID, text, once string) (bridge.SendReply, error)
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func New(app *state.App) *Model {
	m := &Model{
		app:          app,
		sessions:     map[string]*session{},
		Entries:      ui.NewSignalFunc([]*Entry(nil), slices.Equal),
		Status:       ui.NewSignal(StatusIdle),
		ErrMsg:       ui.NewSignal(""),
		Older:        ui.NewSignal(""),
		LoadingOlder: ui.NewSignal(false),
		Sending:      ui.NewSignal(false),
		Draft:        ui.NewSignal(""),
		Attachments:  ui.NewSignalFunc([]feature.Attachment(nil), slices.Equal),
	}
	m.setMarkdownTheme()
	app.Client.On("transcript.update", func(raw json.RawMessage) {
		var ev bridge.TranscriptUpdate
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		m.dispatch(func() { m.applyUpdate(ev) })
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

func (m *Model) setMarkdownTheme() {
	p := m.app.Palettes.Peek()
	m.md.Theme = theme.MarkdownTheme(p.Light, p.Dark)
}

func (m *Model) session(id string) *session {
	if id == "" {
		return nil
	}
	s := m.sessions[id]
	if s == nil {
		s = &session{
			id:         id,
			transcript: NewTranscript(),
			byIndex:    map[int]*Entry{},
		}
		m.sessions[id] = s
	}
	return s
}

func (m *Model) current() *session {
	if m.taskID == "" {
		return nil
	}
	return m.session(m.taskID)
}

func (m *Model) show(s *session) {
	if s == nil {
		m.Status.Set(StatusIdle)
		m.ErrMsg.Set("")
		m.Older.Set("")
		m.LoadingOlder.Set(false)
		m.Sending.Set(false)
		m.Draft.Set("")
		m.Attachments.Set(nil)
		m.Entries.Set(nil)
		return
	}
	m.project(s, true)
}

func (m *Model) publish(s *session) {
	if s == nil || m.taskID != s.id {
		return
	}
	m.project(s, false)
}

func (m *Model) project(s *session, draft bool) {
	m.Status.Set(s.status)
	m.ErrMsg.Set(s.errMsg)
	m.Older.Set(s.older)
	m.LoadingOlder.Set(s.loadingOlder)
	m.Sending.Set(s.sending)
	if draft {
		m.Draft.Set(s.draft)
	}
	m.Attachments.Set(s.attachments)
	m.Entries.Set(s.entries)
}

func (m *Model) ensureLoaded(s *session) {
	if !m.app.IsOpen() {
		return
	}
	if s.loaded {
		if !s.subscribed {
			m.subscribe(s)
		}
		return
	}
	if !s.loading {
		m.startLoad(s)
	}
}

func (m *Model) saveDraft() {
	s := m.current()
	if s != nil {
		s.draft = m.Draft.Peek()
	}
}

func (m *Model) Select(id string) {
	old := m.taskID
	if old == id {
		if id != "" {
			m.ensureLoaded(m.session(id))
		}
		return
	}
	if old != "" {
		m.saveDraft()
		if s := m.sessions[old]; s != nil {
			m.stopSettle(s)
			for _, e := range s.byIndex {
				if !e.Done.Peek() {
					e.Done.Set(true)
				}
			}
			if s.subscribed && m.app.IsOpen() {
				go m.unsubscribe(old)
			}
			s.subscribed = false
		}
	}
	m.taskID = id
	if id == "" {
		m.show(nil)
		return
	}
	s := m.session(id)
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
	s := m.current()
	if s == nil {
		return
	}
	s.gen++
	m.stopSettle(s)
	s.loaded = false
	s.loading = false
	s.subscribed = false
	s.status = StatusLoading
	s.errMsg = ""
	s.cursor = ""
	s.older = ""
	s.byIndex = map[int]*Entry{}
	s.entries = nil
	s.transcript = NewTranscript()
	m.publish(s)
	m.startLoad(s)
}

func (m *Model) unsubscribe(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = m.do(ctx, "transcript.unsubscribe", map[string]any{"taskId": id}, nil)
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
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var read bridge.TranscriptRead
		err := m.do(ctx, "output.read", map[string]any{"taskId": id, "limit": pageSize}, &read)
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
	s.transcript = NewTranscript()
	s.byIndex = map[int]*Entry{}
	s.loading = false
	s.loaded = true
	s.errMsg = ""
	if read.Source != "history" || read.History == nil {
		s.cursor = ""
		s.older = ""
		s.status = StatusEmpty
		m.rebuild(s)
		m.publish(s)
		return
	}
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
	m.reconcilePending(s)
	m.rebuild(s)
	m.publish(s)
	m.subscribe(s)
}

func (m *Model) subscribe(s *session) {
	if s == nil || s.id == "" || s.subscribed {
		return
	}
	s.subscribed = true
	id := s.id
	cursor := s.cursor
	go func() {
		args := map[string]any{"taskId": id}
		if cursor != "" {
			args["cursor"] = cursor
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = m.do(ctx, "transcript.subscribe", args, nil)
	}()
}

func (m *Model) reconnect() {
	s := m.current()
	if s == nil {
		return
	}
	if s.loaded {
		s.subscribed = false
		m.subscribe(s)
		return
	}
	if !s.loading {
		m.startLoad(s)
	}
}

func (m *Model) applyUpdate(ev bridge.TranscriptUpdate) {
	if ev.TaskID == "" {
		return
	}
	s := m.sessions[ev.TaskID]
	if s == nil {
		if m.taskID != ev.TaskID {
			return
		}
		s = m.session(ev.TaskID)
	}
	if ev.Reset {
		m.stopSettle(s)
		s.transcript = NewTranscript()
		s.byIndex = map[int]*Entry{}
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
		m.reconcilePending(s)
		for _, e := range s.byIndex {
			e.Done.Set(true)
		}
		m.rebuild(s)
		m.publish(s)
		return
	}
	if ev.Source == "history" && ev.History != nil {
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
		m.reconcilePending(s)
		m.rebuild(s)
		m.publish(s)
	}
}

func (m *Model) rebuild(s *session) {
	raws := s.transcript.Entries()
	next := make(map[int]*Entry, len(raws))
	list := make([]*Entry, 0, len(raws)+len(s.pending))
	var changed *Entry
	for _, r := range raws {
		e := s.byIndex[r.Index]
		if e == nil {
			e = &Entry{
				Key:   "t:" + strconv.Itoa(r.Index),
				Index: r.Index,
				Role:  r.Role,
				Text:  ui.NewSignal(r.Text),
				Done:  ui.NewSignal(true),
				Tools: ui.NewSignalFunc(r.Tools, toolsEqual),
			}
		} else {
			if e.Role != r.Role {
				e.Role = r.Role
			}
			if e.Text.Peek() != r.Text {
				e.Text.Set(r.Text)
				changed = e
			}
			if !toolsEqual(e.Tools.Peek(), r.Tools) {
				e.Tools.Set(r.Tools)
			}
		}
		next[r.Index] = e
		list = append(list, e)
	}
	s.byIndex = next
	if changed != nil && len(list) > 0 && changed == list[len(list)-1] && changed.Role == "assistant" {
		changed.Done.Set(false)
		m.armSettle(s, changed)
	}
	list = append(list, s.pending...)
	s.entries = list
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

func (m *Model) reconcilePending(s *session) {
	if len(s.pending) == 0 {
		return
	}
	msgs := s.transcript.UserMessagesAfter(-1)
	used := map[int]bool{}
	keep := s.pending[:0]
	for _, p := range s.pending {
		key := normalizeText(p.Text.Peek())
		matched := false
		for _, msg := range msgs {
			if used[msg.Index] || msg.Index <= p.afterIndex {
				continue
			}
			if normalizeText(msg.Text) == key {
				used[msg.Index] = true
				matched = true
				break
			}
		}
		if !matched {
			keep = append(keep, p)
		}
	}
	s.pending = keep
}

func (m *Model) Send() {
	s := m.current()
	if s == nil {
		return
	}
	text := strings.TrimSpace(m.Draft.Peek())
	if text == "" || s.sending {
		return
	}
	if !m.app.IsOpen() {
		m.toast(i18n.T("chat.offline"))
		return
	}
	attachments := append([]feature.Attachment(nil), s.attachments...)
	prompt := text
	if len(attachments) > 0 {
		var b strings.Builder
		b.WriteString(text)
		for i, a := range attachments {
			b.WriteString(fmt.Sprintf("\nfiles[%d]: %s", i, a.Path))
		}
		prompt = b.String()
	}
	s.draft = ""
	s.sending = true
	s.attachments = nil
	if m.taskID == s.id {
		m.Draft.Set("")
	}
	m.nextCount++
	p := &Entry{
		Key:        "p:" + strconv.Itoa(m.nextCount),
		Role:       "user",
		Text:       ui.NewSignal(text),
		Done:       ui.NewSignal(true),
		Tools:      ui.NewSignalFunc([]Tool(nil), toolsEqual),
		Pending:    true,
		afterIndex: s.transcript.MaxIndex(),
	}
	s.pending = append(s.pending, p)
	m.rebuild(s)
	m.publish(s)
	id := s.id
	once := newOnce()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		var reply bridge.SendReply
		var err error
		if m.sendOnce != nil {
			reply, err = m.sendOnce(id, prompt, once)
		} else {
			err = m.do(ctx, "tab.send", map[string]any{"taskId": id, "prompt": prompt, "once": once}, &reply)
		}
		m.dispatch(func() { m.finishSend(s, p, text, attachments, reply, err) })
	}()
}

func (m *Model) finishSend(s *session, p *Entry, text string, attachments []feature.Attachment, reply bridge.SendReply, err error) {
	s.sending = false
	if err == nil && (reply.Delivered || reply.Queued) {
		m.publish(s)
		return
	}
	found := false
	for i, q := range s.pending {
		if q == p {
			s.pending = append(s.pending[:i], s.pending[i+1:]...)
			found = true
			break
		}
	}
	if !found {
		m.publish(s)
		return
	}
	m.rebuild(s)
	if s.draft == "" {
		s.draft = text
		if s.id == m.taskID && m.Draft.Peek() == "" {
			m.Draft.Set(text)
		}
	}
	if len(attachments) > 0 && len(s.attachments) == 0 {
		s.attachments = attachments
	}
	m.publish(s)
	reason := ""
	if err != nil {
		reason = errorText(err)
	} else {
		reason = reply.Reason
	}
	msg := i18n.T("chat.sendFailed")
	if reason != "" {
		msg += ": " + reason
	}
	if s.id != m.taskID {
		if title := m.sessionTitle(s.id); title != "" {
			msg = title + " · " + msg
		}
	}
	m.toast(msg)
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
	s := m.current()
	if s == nil || s.older == "" || s.loadingOlder {
		return
	}
	s.loadingOlder = true
	m.publish(s)
	older := s.older
	id := s.id
	gen := s.gen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var read bridge.TranscriptRead
		err := m.do(ctx, "output.read", map[string]any{
			"taskId": id, "cursor": older, "source": "history", "limit": pageSize,
		}, &read)
		m.dispatch(func() {
			if gen != s.gen {
				return
			}
			s.loadingOlder = false
			if err != nil {
				m.publish(s)
				m.toast(i18n.T("chat.loadFailed") + ": " + errorText(err))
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
	}
	m.Draft.Set(text)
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

func (m *Model) AddAttachment(a feature.Attachment) {
	s := m.current()
	if s == nil {
		return
	}
	m.addAttachmentTo(s, a)
}

func (m *Model) AddAttachmentFor(taskID string, a feature.Attachment) {
	s := m.session(taskID)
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
	if m.taskID == s.id {
		m.Attachments.Set(append([]feature.Attachment(nil), s.attachments...))
	}
}

func (m *Model) RemoveAttachment(id string) {
	s := m.current()
	if s == nil {
		return
	}
	m.removeAttachmentsFrom(s, []string{id})
}

func (m *Model) RemoveAttachmentsFor(taskID string, ids []string) {
	s := m.sessions[taskID]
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
	if m.taskID == s.id {
		m.Attachments.Set(append([]feature.Attachment(nil), s.attachments...))
	}
}

func (m *Model) ClearAttachments() {
	s := m.current()
	if s == nil {
		return
	}
	s.attachments = nil
	if m.taskID == s.id {
		m.Attachments.Set(nil)
	}
}

func (m *Model) SetDraftFor(taskID, text string) {
	s := m.session(taskID)
	if s == nil {
		return
	}
	s.draft = text
	if m.taskID == s.id {
		m.Draft.Set(text)
	}
}

func (m *Model) composerHandle() feature.ComposerHandle {
	return feature.ComposerHandle{
		TaskID:      func() string { return m.taskID },
		Draft:       func() string { return m.Draft.Get() },
		SetDraft:    m.SetDraft,
		SetDraftFor: m.SetDraftFor,
		Insert:      m.InsertText,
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
		Send:    m.Send,
		Sending: func() bool { return m.Sending.Get() },
		AddAttachment: func(a feature.Attachment) {
			m.AddAttachment(a)
		},
		AddAttachmentFor:     m.AddAttachmentFor,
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
