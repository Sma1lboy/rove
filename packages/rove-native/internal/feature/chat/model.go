package chat

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/bridge"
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
}

type Model struct {
	app *state.App
	ctx *ui.Context

	taskID string
	gen    int
	cursor string

	transcript *Transcript
	byIndex    map[int]*Entry
	pending    []*Entry

	Entries      *ui.Signal[[]*Entry]
	Status       *ui.Signal[Status]
	ErrMsg       *ui.Signal[string]
	Older        *ui.Signal[string]
	LoadingOlder *ui.Signal[bool]
	Sending      *ui.Signal[bool]
	Draft        *ui.Signal[string]

	input        ui.Element
	md           markdown.Options
	settle       *time.Timer
	cancelSettle func()
	settleSeq    int
	nextPending  int
	sendOnce     func(taskID, text, once string) (bridge.SendReply, error)
}

func New(app *state.App) *Model {
	m := &Model{
		app:          app,
		transcript:   NewTranscript(),
		byIndex:      map[int]*Entry{},
		Entries:      ui.NewSignalFunc([]*Entry(nil), slices.Equal),
		Status:       ui.NewSignal(StatusIdle),
		ErrMsg:       ui.NewSignal(""),
		Older:        ui.NewSignal(""),
		LoadingOlder: ui.NewSignal(false),
		Sending:      ui.NewSignal(false),
		Draft:        ui.NewSignal(""),
	}
	m.setMarkdownTheme()
	app.Client.On("transcript.update", func(raw json.RawMessage) {
		var ev bridge.TranscriptUpdate
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		app.Post(func() { m.applyUpdate(ev) })
	})
	app.Client.OnOpen(func() {
		app.Post(func() {
			if m.taskID != "" {
				m.Select(m.taskID)
			}
		})
	})
	return m
}

func (m *Model) setMarkdownTheme() {
	p := m.app.Palettes.Peek()
	m.md.Theme = theme.MarkdownTheme(p.Light, p.Dark)
}

func (m *Model) Select(id string) {
	old := m.taskID
	m.gen++
	m.stopSettle()
	if old != "" && old != id && m.app.IsOpen() {
		go m.unsubscribe(old)
	}
	m.taskID = id
	m.transcript = NewTranscript()
	m.byIndex = map[int]*Entry{}
	m.pending = nil
	m.cursor = ""
	m.Older.Set("")
	m.LoadingOlder.Set(false)
	m.Sending.Set(false)
	m.ErrMsg.Set("")
	if id == "" {
		m.Status.Set(StatusIdle)
		m.Entries.Set(nil)
		return
	}
	m.Status.Set(StatusLoading)
	m.Entries.Set(nil)
	m.setMarkdownTheme()
	gen := m.gen
	go m.load(id, gen)
}

func (m *Model) focusInput() {
	if m.input.Valid() {
		m.input.Focus()
	}
}

func (m *Model) Retry() {
	if m.taskID != "" {
		m.Select(m.taskID)
	}
}

func (m *Model) unsubscribe(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = m.app.Client.Request(ctx, "transcript.unsubscribe", map[string]any{"taskId": id}, nil)
}

func (m *Model) load(id string, gen int) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var read bridge.TranscriptRead
	err := m.app.Client.Request(ctx, "output.read", map[string]any{"taskId": id, "limit": pageSize}, &read)
	m.app.Post(func() {
		if gen != m.gen {
			return
		}
		if err != nil {
			m.Status.Set(StatusError)
			m.ErrMsg.Set(errorText(err))
			return
		}
		m.applyRead(read)
	})
}

func (m *Model) applyRead(read bridge.TranscriptRead) {
	m.stopSettle()
	m.transcript = NewTranscript()
	m.byIndex = map[int]*Entry{}
	m.pending = nil
	m.Sending.Set(false)
	if read.Source != "history" || read.History == nil {
		m.cursor = ""
		m.Older.Set("")
		m.Status.Set(StatusEmpty)
		m.rebuild()
		return
	}
	m.transcript.Merge(read.History.Messages, read.History.FirstIndex)
	m.cursor = deref(read.Cursor)
	if read.OlderCursor != nil {
		m.Older.Set(*read.OlderCursor)
	} else {
		m.Older.Set("")
	}
	m.Status.Set(StatusReady)
	m.rebuild()
	m.subscribe()
}

func (m *Model) subscribe() {
	id := m.taskID
	if id == "" {
		return
	}
	cursor := m.cursor
	go func() {
		args := map[string]any{"taskId": id}
		if cursor != "" {
			args["cursor"] = cursor
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = m.app.Client.Request(ctx, "transcript.subscribe", args, nil)
	}()
}

func (m *Model) applyUpdate(ev bridge.TranscriptUpdate) {
	if m.taskID == "" || ev.TaskID != m.taskID {
		return
	}
	if ev.Reset {
		m.stopSettle()
		m.transcript = NewTranscript()
		m.byIndex = map[int]*Entry{}
		if ev.Source == "history" && ev.History != nil {
			m.transcript.Merge(ev.History.Messages, ev.History.FirstIndex)
			m.cursor = deref(ev.Cursor)
			if ev.OlderCursor != nil {
				m.Older.Set(*ev.OlderCursor)
			} else {
				m.Older.Set("")
			}
			m.Status.Set(StatusReady)
		} else {
			m.cursor = ""
			m.Older.Set("")
			m.Status.Set(StatusEmpty)
		}
		m.reconcilePending()
		for _, e := range m.byIndex {
			e.Done.Set(true)
		}
		m.rebuild()
		return
	}
	if ev.Source == "history" && ev.History != nil {
		m.transcript.Merge(ev.History.Messages, ev.History.FirstIndex)
		if ev.Cursor != nil {
			m.cursor = *ev.Cursor
		}
		if ev.OlderCursor != nil {
			m.Older.Set(*ev.OlderCursor)
		}
		if m.Status.Peek() != StatusReady {
			m.Status.Set(StatusReady)
		}
		m.reconcilePending()
		m.rebuild()
	}
}

func (m *Model) rebuild() {
	raws := m.transcript.Entries()
	next := make(map[int]*Entry, len(raws))
	list := make([]*Entry, 0, len(raws)+len(m.pending))
	var changed *Entry
	for _, r := range raws {
		e := m.byIndex[r.Index]
		if e == nil {
			e = &Entry{
				Key:   "t:" + strconv.Itoa(r.Index),
				Index: r.Index,
				Role:  r.Role,
				Text:  ui.NewSignal(r.Text),
				Done:  ui.NewSignal(true),
				Tools: ui.NewSignalFunc(r.Tools, slices.Equal),
			}
		} else {
			if e.Role != r.Role {
				e.Role = r.Role
			}
			if e.Text.Peek() != r.Text {
				e.Text.Set(r.Text)
				changed = e
			}
			if !slices.Equal(e.Tools.Peek(), r.Tools) {
				e.Tools.Set(r.Tools)
			}
		}
		next[r.Index] = e
		list = append(list, e)
	}
	m.byIndex = next
	if changed != nil && len(list) > 0 && changed == list[len(list)-1] && changed.Role == "assistant" {
		changed.Done.Set(false)
		m.armSettle(changed)
	}
	list = append(list, m.pending...)
	m.Entries.Set(list)
}

func (m *Model) armSettle(e *Entry) {
	m.stopSettle()
	gen := m.gen
	seq := m.settleSeq
	finish := func() {
		if gen != m.gen || seq != m.settleSeq {
			return
		}
		if m.byIndex[e.Index] == e {
			e.Done.Set(true)
		}
	}
	if m.ctx != nil {
		m.cancelSettle = m.ctx.After(450*time.Millisecond, func() { m.app.Post(finish) })
		return
	}
	m.settle = time.AfterFunc(450*time.Millisecond, func() { m.app.Post(finish) })
}

func (m *Model) stopSettle() {
	m.settleSeq++
	if m.settle != nil {
		m.settle.Stop()
		m.settle = nil
	}
	if m.cancelSettle != nil {
		m.cancelSettle()
		m.cancelSettle = nil
	}
}

func (m *Model) reconcilePending() {
	if len(m.pending) == 0 {
		return
	}
	texts := m.transcript.UserTexts()
	keep := m.pending[:0]
	for _, p := range m.pending {
		key := normalizeText(p.Text.Peek())
		if texts[key] > 0 {
			texts[key]--
			continue
		}
		keep = append(keep, p)
	}
	m.pending = keep
}

func (m *Model) dropPending(e *Entry) {
	for i, p := range m.pending {
		if p == e {
			m.pending = append(m.pending[:i], m.pending[i+1:]...)
			break
		}
	}
	m.rebuild()
}

func (m *Model) Send() {
	text := strings.TrimSpace(m.Draft.Peek())
	if text == "" || m.taskID == "" || m.Sending.Peek() {
		return
	}
	if !m.app.IsOpen() {
		m.toast(i18n.T("chat.offline"))
		return
	}
	m.Draft.Set("")
	m.Sending.Set(true)
	m.nextPending++
	p := &Entry{
		Key:     "p:" + strconv.Itoa(m.nextPending),
		Role:    "user",
		Text:    ui.NewSignal(text),
		Done:    ui.NewSignal(true),
		Tools:   ui.NewSignalFunc([]Tool(nil), slices.Equal),
		Pending: true,
	}
	m.pending = append(m.pending, p)
	m.rebuild()
	id := m.taskID
	gen := m.gen
	once := newOnce()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		var reply bridge.SendReply
		var err error
		if m.sendOnce != nil {
			reply, err = m.sendOnce(id, text, once)
		} else {
			err = m.app.Client.Request(ctx, "tab.send", map[string]any{"taskId": id, "prompt": text, "once": once}, &reply)
		}
		m.app.Post(func() {
			if gen != m.gen {
				return
			}
			m.Sending.Set(false)
			if err == nil && (reply.Delivered || reply.Queued) {
				return
			}
			m.dropPending(p)
			if m.Draft.Peek() == "" {
				m.Draft.Set(text)
			}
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
			m.toast(msg)
		})
	}()
}

func (m *Model) LoadOlder() {
	older := m.Older.Peek()
	if older == "" || m.LoadingOlder.Peek() || m.taskID == "" {
		return
	}
	m.LoadingOlder.Set(true)
	id := m.taskID
	gen := m.gen
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var read bridge.TranscriptRead
		err := m.app.Client.Request(ctx, "output.read", map[string]any{
			"taskId": id, "cursor": older, "source": "history", "limit": pageSize,
		}, &read)
		m.app.Post(func() {
			if gen != m.gen {
				return
			}
			m.LoadingOlder.Set(false)
			if err != nil {
				m.toast(i18n.T("chat.loadFailed") + ": " + errorText(err))
				return
			}
			if read.History != nil {
				m.transcript.Merge(read.History.Messages, read.History.FirstIndex)
			}
			if read.OlderCursor != nil {
				m.Older.Set(*read.OlderCursor)
			} else {
				m.Older.Set("")
			}
			m.rebuild()
		})
	}()
}

func (m *Model) toast(msg string) {
	if m.ctx != nil {
		m.ctx.Toast(msg)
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

func newOnce() string {
	var b [12]byte
	if _, err := rand.Read(b[:]); err == nil {
		return hex.EncodeToString(b[:])
	}
	return "once-" + strconv.FormatUint(onceSeq.Add(1), 36)
}
