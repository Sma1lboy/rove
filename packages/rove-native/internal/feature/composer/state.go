package composer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const tabID = "tab-1"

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
	ID           string               `json:"id"`
	Name         string               `json:"name"`
	Protocol     string               `json:"protocol"`
	Icon         *icons.RawEngineIcon `json:"icon"`
	Models       []modelOption        `json:"models"`
	EffortLevels []string             `json:"effortLevels"`
	AcceptsModel *bool                `json:"acceptsModel"`
	icon         engineIcon
}

type queueItem struct {
	ID        string `json:"id"`
	TaskID    string `json:"taskId"`
	TabID     string `json:"tabId"`
	Text      string `json:"text"`
	Waits     string `json:"waits"`
	LastError string `json:"lastError"`
}

type pendingAttachment struct {
	Key    string
	Name   string
	Bitmap ui.ImageSource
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

	caret         *ui.Signal[int]
	open          *ui.Signal[bool]
	kind          *ui.Signal[string]
	items         *ui.Signal[[]pickerItem]
	cursor        *ui.Signal[int]
	loading       *ui.Signal[bool]
	pickErr       *ui.Signal[string]
	lastDraft     string
	trigger       trigger
	token         string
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
	modelRaw     map[string]sessionModelReply
	engines      []engineInfo
	enginesBusy  bool
	switching    bool

	queueSig *ui.Signal[[]queueItem]
	queueErr *ui.Signal[string]
	queueSeq int
	tick     *ui.Signal[int]

	pending     map[string][]pendingAttachment
	pendingSig  *ui.Signal[[]pendingAttachment]
	thumbs      map[string]ui.ImageSource
	thumbsSig   *ui.Signal[map[string]ui.ImageSource]
	thumbReq    map[string]bool
	afterUpload map[string]string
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
	modeWant      *ui.Signal[string]
	modeWantSince float64
	modeWantSeq   int
	modeWait      time.Duration

	voiceSig    *ui.Signal[voiceInfo]
	voiceStart  func() (voiceRecorder, error)
	voiceTake   voiceRecorder
	voiceTaskID string
	voiceRun    atomic.Uint64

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
		pickErr:       ui.NewSignal(""),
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
		modelRaw:      map[string]sessionModelReply{},
		queueSig:      ui.NewSignalFunc([]queueItem(nil), slices.Equal),
		queueErr:      ui.NewSignal(""),
		tick:          ui.NewSignal(0),
		pending:       map[string][]pendingAttachment{},
		pendingSig:    ui.NewSignalFunc([]pendingAttachment(nil), slices.Equal),
		thumbs:        map[string]ui.ImageSource{},
		thumbsSig:     ui.NewSignalFunc(map[string]ui.ImageSource{}, imageMapEqual),
		thumbReq:      map[string]bool{},
		afterUpload:   map[string]string{},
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
	if slices.Contains(formats, transfer.FileList) {
		data := clip.Data(transfer.FileList, transfer.URIList)
		if paths, err := data.Files(); err == nil && len(paths) > 0 {
			return nil, paths
		}
	}
	if slices.Contains(formats, transfer.PNG) {
		data := clip.Data(transfer.PNG)
		if b, err := data.Read(transfer.PNG); err == nil && len(b) > 0 {
			return b, nil
		}
	}
	return nil, nil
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
	ui.Watch(func() string { return s.app.Selected.Get() }, func(id, _ string) {
		s.selectTask(id)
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

func (s *composerState) selectTask(id string) {
	if id == s.taskID {
		return
	}
	s.taskID = id
	s.trigger = trigger{}
	s.token = ""
	s.dismissed = ""
	s.lastDraft = ""
	s.cursor.Set(0)
	s.open.Set(false)
	s.items.Set(nil)
	s.loading.Set(false)
	s.pickErr.Set("")
	s.kind.Set("")
	s.queueSig.Set(nil)
	s.queueErr.Set("")
	s.queueSeq++
	s.engineOpen.Set(false)
	s.engineCursor.Set(0)
	s.contextOpen.Set(false)
	s.modeOpen.Set(false)
	s.modeCursor.Set(0)
	s.contextRun.Add(1)
	s.contextSig.Set(nil)
	s.modeWant.Set("")
	s.modeWantSeq++
	s.liveSig.Set(liveInfo{})
	s.cancelVoiceRecording()
	if s.stopping.Peek() && s.stoppingTask != "" && s.stoppingTask != id {
		s.stoppingTask = ""
		s.stopping.Set(false)
		s.stopSeq++
	}
	s.pendingSig.Set(slices.Clone(s.pending[id]))
	if id == "" {
		s.modelSig.Set(sessionModelInfo{})
		s.subscribeLive("")
		return
	}
	s.modelSig.Set(s.buildModelInfo(id))
	if len(s.engines) == 0 {
		s.fetchEngines()
	}
	s.fetchModel(id)
	s.fetchQueue(id)
	s.fetchContext(id)
	s.subscribeLive(id)
	s.refresh()
	s.lastDraft = s.draftPeek()
}

func (s *composerState) draftPeek() string {
	if s.handle.Draft == nil {
		return ""
	}
	return s.handle.Draft()
}

func (s *composerState) onOpen() {
	s.filesFailed = map[string]bool{}
	s.commandsTaken = map[string]bool{}
	s.fetchVoiceStatus()
	id := s.app.Selected.Peek()
	if id == "" {
		return
	}
	s.fetchEngines()
	s.fetchModel(id)
	s.fetchQueue(id)
	s.fetchContext(id)
	s.subscribeLive(id)
	s.refresh()
}

func (s *composerState) fetchEngines() {
	if s.enginesBusy || !s.app.IsOpen() {
		return
	}
	s.enginesBusy = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Engines []engineInfo `json:"engines"`
		}
		err := s.do(ctx, "engines.list", map[string]any{"all": true}, &reply)
		s.dispatch(func() {
			s.enginesBusy = false
			if err != nil {
				return
			}
			s.engines = reply.Engines
			for i := range s.engines {
				icon := icons.ParseEngineIcon(s.engines[i].Icon)
				s.engines[i].icon = engineIcon{svg: icon.SVG, img: icon.Img}
			}
			if id := s.taskID; id != "" && id == s.app.Selected.Peek() {
				s.modelSig.Set(s.buildModelInfo(id))
			}
		})
	}()
}

func (s *composerState) fetchModel(taskID string) {
	if taskID == "" || !s.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply sessionModelReply
		err := s.do(ctx, "session.model", map[string]any{"taskId": taskID, "tabId": tabID}, &reply)
		s.dispatch(func() {
			if err != nil || s.app.Selected.Peek() != taskID {
				return
			}
			s.modelRaw[taskID] = reply
			s.modelSig.Set(s.buildModelInfo(taskID))
		})
	}()
}

func (s *composerState) fetchQueue(taskID string) {
	if taskID == "" || !s.app.IsOpen() {
		return
	}
	s.queueSeq++
	seq := s.queueSeq
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Items []queueItem `json:"items"`
		}
		err := s.do(ctx, "queue.list", map[string]any{"taskId": taskID}, &reply)
		s.dispatch(func() {
			if seq != s.queueSeq || s.taskID != taskID {
				return
			}
			if err != nil {
				s.queueSig.Set(nil)
				s.queueErr.Set(requestError(err))
				return
			}
			items := make([]queueItem, 0, len(reply.Items))
			for _, item := range reply.Items {
				if item.TabID == "" || item.TabID == tabID {
					items = append(items, item)
				}
			}
			s.queueErr.Set("")
			s.queueSig.Set(items)
		})
	}()
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	for _, t := range app.Tasks.Get() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func taskProtocol(app *state.App, id string) string {
	t, ok := taskByID(app, id)
	if !ok || t.Engine == nil {
		return ""
	}
	if t.Engine.Protocol != "" {
		return t.Engine.Protocol
	}
	return t.Engine.ID
}

func taskRunning(t bridge.TaskRow) bool {
	if t.RowStatus != nil {
		return t.RowStatus.Kind == "running"
	}
	return t.Activity != nil && t.Activity.State == "running"
}

func turnRunning(app *state.App) bool {
	t, ok := app.SelectedTask()
	if !ok {
		return false
	}
	if taskRunning(t) {
		return true
	}
	s := stateOf(app)
	return s.taskID == t.ID && s.liveSig.Get().Working
}

func (sc *composerState) liveWorkingFor(taskID string) bool {
	return sc.taskID == taskID && sc.liveSig.Peek().Working
}

func (sc *composerState) taskLiveRunning(taskID string) bool {
	return taskRunningByID(sc.app, taskID) || sc.liveWorkingFor(taskID)
}

func (sc *composerState) reconcileStopping() {
	if !sc.stopping.Peek() {
		return
	}
	id := sc.stoppingTask
	if id == "" || !sc.taskLiveRunning(id) {
		sc.stoppingTask = ""
		sc.stopping.Set(false)
		sc.stopSeq++
	}
}

func taskRunningByID(app *state.App, id string) bool {
	t, ok := taskByID(app, id)
	return ok && taskRunning(t)
}

func requestError(err error) string {
	if err == nil {
		return ""
	}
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

func modKey() string {
	if runtime.GOOS == "darwin" {
		return "⌘"
	}
	return "Ctrl"
}

func sendQueueLabel() string {
	return strings.ReplaceAll(i18n.T("composer.sendQueue"), "{key}", modKey())
}
