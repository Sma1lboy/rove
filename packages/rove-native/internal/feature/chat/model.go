package chat

import (
	"context"
	"encoding/json"
	"rove-native/internal/feature/chat/readplace"
	"slices"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/chat/rich"
	"rove-native/internal/state"
)

const pageSize = 50

type Model struct {
	app *state.App
	ctx *ui.Context

	registry  *feature.Registry
	docked    bool
	sessions  map[string]*session
	taskID    string
	tabID     string
	nextCount int
	statePath string
	restored  persistedChat
	prefill   map[string]string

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
	places     map[string]readplace.Place
	post       func(func())
	request    func(ctx context.Context, op string, args any, out any) error
	rich       *rich.View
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
	m.rich = m.newRich()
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

func (m *Model) after(d time.Duration, fn func()) func() {
	if m.ctx != nil {
		return m.ctx.After(d, func() { m.dispatch(fn) })
	}
	timer := time.AfterFunc(d, func() { m.dispatch(fn) })
	return func() { timer.Stop() }
}

func (m *Model) sessionTitle(id string) string {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t.Name()
		}
	}
	return ""
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
