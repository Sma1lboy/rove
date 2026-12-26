package composer

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

const firstTab = "tab-1"

type modelOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type sessionModelInfo struct {
	Loaded       bool
	Engine       string
	Name         string
	Icon         engineIcon
	Model        string
	Effort       string
	Protocol     string
	Models       []modelOption
	EffortLevels []string
	AcceptsModel bool
}

type sessionModelReply struct {
	Engine *string       `json:"engine"`
	Model  *string       `json:"model"`
	Source string        `json:"source"`
	Models []modelOption `json:"models"`
	Pinned *string       `json:"pinned"`
	Effort *string       `json:"effort"`
}

type engineInfo struct {
	ID           string         `json:"id"`
	Name         string         `json:"name"`
	Protocol     string         `json:"protocol"`
	Icon         *rawEngineIcon `json:"icon"`
	Models       []modelOption  `json:"models"`
	EffortLevels []string       `json:"effortLevels"`
	AcceptsModel *bool          `json:"acceptsModel"`
	Ready        *bool          `json:"ready"`
	icon         engineIcon
}

type queueItem struct {
	ID        string `json:"id"`
	TaskID    string `json:"taskId"`
	TabID     string `json:"tabId"`
	Text      string `json:"text"`
	Waits     string `json:"waits"`
	LastError string `json:"lastError"`
	Restart   struct {
		Model  string `json:"model"`
		Effort string `json:"effort"`
	} `json:"restart"`
	By struct {
		Name string `json:"name"`
	} `json:"by"`
}

type pendingAttachment struct {
	Key     string
	Name    string
	Bitmap  ui.ImageSource
	Percent int
	Waiting bool
	Failed  string
}

type composerState struct {
	app       *state.App
	ctx       *ui.Context
	request   func(context.Context, string, any, any) error
	post      func(func())
	clip      func() ([]byte, []string)
	pickFiles func() ([]string, error)

	bound  bool
	handle feature.ComposerHandle
	taskID string
	tabRaw string

	caret         *ui.Signal[int]
	open          *ui.Signal[bool]
	kind          *ui.Signal[string]
	items         *ui.Signal[[]pickerItem]
	cursor        *ui.Signal[int]
	loading       *ui.Signal[bool]
	lastDraft     string
	trigger       trigger
	token         string
	acceptOnLoad  string
	dismissed     string
	files         map[string][]string
	filesBusy     map[string]bool
	filesFailed   map[string]bool
	commands      map[string][]commandEntry
	commandsBusy  map[string]bool
	commandsTaken map[string]bool

	modelSig     *ui.Signal[sessionModelInfo]
	modelBusy    *ui.Signal[bool]
	engineOpen   *ui.Signal[bool]
	engineCursor *ui.Signal[int]
	choice       *ui.Signal[engineChoiceState]
	modelSearch  *ui.Signal[string]
	modelRaw     map[string]sessionModelReply
	engines      []engineInfo
	enginesBusy  bool

	queueSig *ui.Signal[[]queueItem]
	queueErr *ui.Signal[string]
	queueSeq int
	tick     *ui.Signal[int]

	pending     map[string][]pendingAttachment
	pendingSig  *ui.Signal[[]pendingAttachment]
	thumbs      map[string]ui.ImageSource
	thumbsSig   *ui.Signal[map[string]ui.ImageSource]
	thumbReq    map[string]bool
	afterUpload map[string]captured
	uploads     map[string]*upload
	seq         atomic.Uint64

	stopping     *ui.Signal[bool]
	stoppingTask string
	stopWait     time.Duration
	stopSeq      int

	contextSig  *ui.Signal[*contextMeter]
	contextOpen *ui.Signal[bool]
	contextRun  atomic.Uint64

	modeOpen      *ui.Signal[bool]
	modeCursor    *ui.Signal[int]
	liveSig       *ui.Signal[liveInfo]
	liveSubSeq    int
	liveTask      string
	liveTab       string
	modeWant      *ui.Signal[string]
	modeWantSince float64
	modeWantSeq   int
	modeWait      time.Duration

	voiceSig    *ui.Signal[voiceInfo]
	voiceStart  func() (voiceRecorder, error)
	voiceTake   voiceRecorder
	voiceTaskID string
	voiceRun    atomic.Uint64
	voiceLive   *voiceLive
	press       *voicePress
	keyPress    *voicePress
	lastTap     time.Time
	heard       map[string]voiceHeard

	cardH          func() float32
	toastInstalled bool
	onToast        func(msg, kind string)
}

var (
	statesMu sync.Mutex
	states   = map[*state.App]*composerState{}
)

func stateOf(app *state.App) *composerState {
	statesMu.Lock()
	defer statesMu.Unlock()
	s := states[app]
	if s == nil {
		s = newState(app)
		states[app] = s
	}
	return s
}

func newState(app *state.App) *composerState {
	s := &composerState{
		app: app,
		request: func(ctx context.Context, op string, args any, out any) error {
			return app.Client.Request(ctx, op, args, out)
		},
		clip: systemClipboard,
		pickFiles: func() ([]string, error) {
			return mygo.Dialog.Open(mygo.OpenDialogOptions{Multiple: true})
		},
		caret:         ui.NewSignal(0),
		open:          ui.NewSignal(false),
		kind:          ui.NewSignal(""),
		items:         ui.NewSignalFunc([]pickerItem(nil), slices.Equal),
		cursor:        ui.NewSignal(0),
		loading:       ui.NewSignal(false),
		files:         map[string][]string{},
		filesBusy:     map[string]bool{},
		filesFailed:   map[string]bool{},
		commands:      map[string][]commandEntry{},
		commandsBusy:  map[string]bool{},
		commandsTaken: map[string]bool{},
		modelSig:      ui.NewSignalFunc(sessionModelInfo{}, modelInfoEqual),
		modelBusy:     ui.NewSignal(false),
		engineOpen:    ui.NewSignal(false),
		engineCursor:  ui.NewSignal(0),
		choice:        ui.NewSignal(engineChoiceState{}),
		modelSearch:   ui.NewSignal(""),
		modelRaw:      map[string]sessionModelReply{},
		queueSig:      ui.NewSignalFunc([]queueItem(nil), slices.Equal),
		queueErr:      ui.NewSignal(""),
		tick:          ui.NewSignal(0),
		pending:       map[string][]pendingAttachment{},
		pendingSig:    ui.NewSignalFunc([]pendingAttachment(nil), slices.Equal),
		thumbs:        map[string]ui.ImageSource{},
		thumbsSig:     ui.NewSignalFunc(map[string]ui.ImageSource{}, imageMapEqual),
		thumbReq:      map[string]bool{},
		afterUpload:   map[string]captured{},
		uploads:       map[string]*upload{},
		stopping:      ui.NewSignal(false),
		stopWait:      5 * time.Second,
		contextSig:    ui.NewSignal[*contextMeter](nil),
		contextOpen:   ui.NewSignal(false),
		modeOpen:      ui.NewSignal(false),
		modeCursor:    ui.NewSignal(0),
		modeWant:      ui.NewSignal(""),
		modeWait:      6 * time.Second,
		liveSig:       ui.NewSignalFunc(liveInfo{}, liveInfoEqual),
		voiceSig:      ui.NewSignalFunc(voiceInfo{}, voiceInfoEqual),
		voiceStart:    startNativeVoice,
	}
	app.Client.OnOpen(func() {
		app.Post(func() { s.onOpen() })
	})
	app.Client.On("live.update", func(raw json.RawMessage) {
		var ev struct {
			TaskID string    `json:"taskId"`
			TabID  string    `json:"tabId"`
			Live   *wireLive `json:"live"`
			At     float64   `json:"at"`
		}
		if json.Unmarshal(raw, &ev) != nil {
			return
		}
		s.dispatch(func() { s.applyLive(ev.TaskID, ev.TabID, ev.Live, ev.At) })
	})
	return s
}

func modelInfoEqual(a, b sessionModelInfo) bool {
	return a.Loaded == b.Loaded && a.Engine == b.Engine && a.Name == b.Name && engineIconEqual(a.Icon, b.Icon) &&
		a.Model == b.Model &&
		a.Effort == b.Effort && a.Protocol == b.Protocol && a.AcceptsModel == b.AcceptsModel &&
		slices.Equal(a.Models, b.Models) && slices.Equal(a.EffortLevels, b.EffortLevels)
}

func imageMapEqual(a, b map[string]ui.ImageSource) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		other, ok := b[k]
		if !ok || other != v {
			return false
		}
	}
	return true
}

func systemClipboard() ([]byte, []string) {
	clip := ui.Current().Clipboard()
	formats := clip.Formats()
	rich := slices.Contains(formats, transfer.Text) &&
		(slices.Contains(formats, transfer.HTML) || slices.Contains(formats, transfer.Format("text/rtf")))
	if slices.Contains(formats, transfer.FileList) {
		data := clip.Data(transfer.FileList, transfer.URIList)
		if paths, err := data.Files(); err == nil && len(paths) > 0 && !(rich && allImages(paths)) {
			return nil, paths
		}
	}
	if !rich && slices.Contains(formats, transfer.PNG) {
		data := clip.Data(transfer.PNG)
		if b, err := data.Read(transfer.PNG); err == nil && len(b) > 0 {
			return b, nil
		}
	}
	return nil, nil
}

func allImages(paths []string) bool {
	for _, p := range paths {
		if !imageExtRe.MatchString(p) {
			return false
		}
	}
	return true
}

func (s *composerState) do(ctx context.Context, op string, args any, out any) error {
	return s.request(ctx, op, args, out)
}

func (s *composerState) dispatch(fn func()) {
	if s.post != nil {
		s.post(fn)
		return
	}
	s.app.Post(fn)
}

func (s *composerState) toast(msg string) {
	s.showToast(msg, "")
}

func (s *composerState) toastError(msg string) {
	s.showToast(msg, "error")
}

func (s *composerState) showToast(msg, kind string) {
	if s.onToast != nil {
		s.onToast(msg, kind)
		return
	}
	if s.ctx == nil {
		return
	}
	if kind == "" {
		s.ctx.Toast(msg)
		return
	}
	s.ctx.AddToast(ui.Toast{Title: msg, Type: kind})
}

func (s *composerState) nextKey(prefix string) string {
	return prefix + fmt.Sprintf("%d", s.seq.Add(1))
}

func (s *composerState) bind(h feature.ComposerHandle) {
	s.ctx = ui.Current()
	s.handle = h
	if s.bound {
		return
	}
	s.bound = true
	ui.OnCleanup(func() {
		s.bound = false
		s.cardH = nil
		s.toastInstalled = false
		s.cancelVoice()
	})
	ui.Watch(func() string {
		_ = s.app.Selected.Get()
		return sessionKey(h.TaskID(), h.TabID())
	}, func(string, string) {
		s.syncSelection(h)
	})
	ui.WatchFunc(func() statusKey {
		t, ok := s.app.SelectedTask()
		if !ok {
			return statusKey{}
		}
		return statusKey{Task: t.ID, State: statusKind(t)}
	}, func(v, prev statusKey) {
		if prev == (statusKey{}) || v == prev {
			return
		}
		s.reconcileStopping()
		if id := s.app.Selected.Peek(); id != "" {
			s.fetchQueue(id)
			s.fetchContext(id)
		}
	}, nil)
}

type statusKey struct {
	Task  string
	State string
}

func statusKind(t bridge.TaskRow) string {
	if t.RowStatus != nil {
		return t.RowStatus.Kind + ":" + t.RowStatus.Reason
	}
	if t.Activity != nil {
		return t.Activity.State
	}
	return ""
}
