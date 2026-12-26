package newsession

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	appstate "rove-native/internal/state"
)

type pendingLaunch struct {
	ID       string `json:"id"`
	Progress string `json:"progress"`
	Error    string `json:"error"`
	Title    string `json:"title"`
	Repo     string `json:"repo"`
	Prompt   string `json:"prompt"`
}

type pendingList struct {
	Starts  []pendingLaunch   `json:"starts"`
	Started map[string]string `json:"started"`
}

type session struct {
	app *appstate.App
	ctx *ui.Context

	request    func(context.Context, string, any, any) error
	post       func(func())
	pickFolder func(title, start string) (string, error)
	pickFiles  func() ([]string, error)
	clip       func() ([]byte, []string)

	engines        *ui.Signal[[]engineRow]
	preferred      *ui.Signal[string]
	reposSaved     *ui.Signal[[]string]
	home           *ui.Signal[string]
	machines       *ui.Signal[[]machineRow]
	sandboxes      *ui.Signal[[]string]
	github         *ui.Signal[githubRepos]
	loadedEngines  *ui.Signal[bool]
	loadedRepos    *ui.Signal[bool]
	loadedMachines *ui.Signal[bool]
	repoLists      *ui.Signal[map[string]remoteRepoList]
	remoteEngines  *ui.Signal[map[string][]remoteEngine]
	probes         *ui.Signal[map[string]probeResult]
	syncGen        *ui.Signal[int]

	prompt      *ui.Signal[string]
	attachments *ui.Signal[[]attachment]
	pending     *ui.Signal[[]pendingAttachment]
	thumbs      *ui.Signal[map[string]ui.ImageSource]

	repoPicked   *ui.Signal[[]string]
	toClones     *ui.Signal[[]string]
	bases        *ui.Signal[map[string]string]
	ungrouped    *ui.Signal[bool]
	repoQuery    *ui.Signal[string]
	branchName   *ui.Signal[string]
	worktree     *ui.Signal[bool]
	enginePicked *ui.Signal[string]
	compareOn    *ui.Signal[bool]
	compareIDs   *ui.Signal[[]string]
	setsPicked   *ui.Signal[map[string]enginePins]
	shellOn      *ui.Signal[bool]
	adoptSel     *ui.Signal[[]string]
	adopting     bool
	seedMachine  string
	seedRepo     string
	machine      *ui.Signal[string]
	autoMachine  *ui.Signal[bool]
	sandbox      *ui.Signal[bool]
	engineThere  *ui.Signal[bool]
	remotePick   *ui.Signal[remotePickState]
	remoteBase   *ui.Signal[string]
	advanced     *ui.Signal[bool]

	busy      *ui.Signal[bool]
	starting  *ui.Signal[bool]
	preparing *ui.Signal[bool]
	opening   *ui.Signal[bool]
	progress  *ui.Signal[string]
	errMsg    *ui.Signal[string]
	blocked   *ui.Signal[bool]
	retryable *ui.Signal[bool]

	mu              sync.Mutex
	savedSets       map[string]enginePins
	repoTouched     bool
	busyFlag        bool
	uncertain       bool
	opened          map[string]string
	dead            map[string]string
	pendingStartID  string
	pendingStartKey string
	retryAt         *time.Time
	startCancel     func()
	editor          *ui.TextAreaElement
	editorEl        ui.Element
	thumbReq        map[string]bool
	probed          map[string]bool
	repProbed       map[string]bool
	engProbed       map[string]bool
	carryFrom       string
	carryRef        string
	uploadSeq       int
	afterUpload     bool
	pendingSelect   []string
	saveDirty       bool
	saveCancel      func()
	openPopups      map[string]bool
}

var (
	statesMu sync.Mutex
	states   = map[*appstate.App]*session{}
)

func stateOf(app *appstate.App) *session {
	statesMu.Lock()
	defer statesMu.Unlock()
	st := states[app]
	if st == nil {
		st = newState(app)
		states[app] = st
	}
	return st
}

func booleanDefault(p *bool, fallback bool) bool {
	if p == nil {
		return fallback
	}
	return *p
}

func newState(app *appstate.App) *session {
	saved := loadPersisted()
	wt := booleanDefault(saved.Worktree, true)
	auto := booleanDefault(saved.AutoMachine, false)
	sets := map[string]enginePins{}
	if saved.EngineSets != nil {
		sets = maps.Clone(saved.EngineSets)
	}
	atts := slicesClone(saved.Attachments)
	st := &session{
		app:            app,
		request:        app.Client.Request,
		post:           app.Post,
		engines:        ui.NewSignalFunc([]engineRow(nil), equalEngines),
		preferred:      ui.NewSignal(saved.PreferredEngine),
		reposSaved:     ui.NewSignalFunc([]string(nil), equalStrings),
		home:           ui.NewSignal(""),
		machines:       ui.NewSignalFunc([]machineRow(nil), equalMachines),
		sandboxes:      ui.NewSignalFunc([]string(nil), equalStrings),
		github:         ui.NewSignalFunc(githubRepos{}, func(a, b githubRepos) bool { return a.Loaded == b.Loaded && slices.Equal(a.Repos, b.Repos) }),
		loadedEngines:  ui.NewSignal(false),
		loadedRepos:    ui.NewSignal(false),
		loadedMachines: ui.NewSignal(false),
		repoLists:      ui.NewSignalFunc(map[string]remoteRepoList{}, equalRepoLists),
		remoteEngines:  ui.NewSignalFunc(map[string][]remoteEngine{}, equalRemoteEngines),
		probes:         ui.NewSignalFunc(map[string]probeResult{}, equalProbes),
		syncGen:        ui.NewSignal(0),
		prompt:         ui.NewSignal(saved.Draft),
		attachments:    ui.NewSignalFunc(atts, equalAttachments),
		pending:        ui.NewSignalFunc([]pendingAttachment(nil), equalPending),
		thumbs:         ui.NewSignalFunc(map[string]ui.ImageSource{}, imageMapEqual),
		repoPicked:     ui.NewSignalFunc([]string(nil), equalStrings),
		toClones:       ui.NewSignalFunc([]string(nil), equalStrings),
		bases:          ui.NewSignalFunc(map[string]string{}, equalBases),
		ungrouped:      ui.NewSignal(true),
		repoQuery:      ui.NewSignal(""),
		branchName:     ui.NewSignal(""),
		worktree:       ui.NewSignal(wt),
		enginePicked:   ui.NewSignal(""),
		compareOn:      ui.NewSignal(false),
		compareIDs:     ui.NewSignalFunc([]string(nil), equalStrings),
		setsPicked:     ui.NewSignalFunc(map[string]enginePins{}, equalSets),
		shellOn:        ui.NewSignal(false),
		adoptSel:       ui.NewSignalFunc([]string(nil), equalStrings),
		machine:        ui.NewSignal(""),
		autoMachine:    ui.NewSignal(auto),
		sandbox:        ui.NewSignal(false),
		engineThere:    ui.NewSignal(false),
		remotePick:     ui.NewSignalFunc(remotePickState{}, func(a, b remotePickState) bool { return a == b }),
		remoteBase:     ui.NewSignal(""),
		advanced:       ui.NewSignal(auto),
		busy:           ui.NewSignal(false),
		starting:       ui.NewSignal(false),
		preparing:      ui.NewSignal(false),
		opening:        ui.NewSignal(false),
		progress:       ui.NewSignal(""),
		errMsg:         ui.NewSignal(""),
		blocked:        ui.NewSignal(false),
		retryable:      ui.NewSignal(false),
		savedSets:      sets,
		opened:         map[string]string{},
		dead:           map[string]string{},
		probed:         map[string]bool{},
		thumbReq:       map[string]bool{},
		repProbed:      map[string]bool{},
		engProbed:      map[string]bool{},
		openPopups:     map[string]bool{},
	}
	st.pickFolder = func(title, start string) (string, error) {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
			Title: title, DefaultPath: start, Directory: true, CreateDirectories: true,
		})
		if err != nil || len(paths) == 0 {
			return "", err
		}
		return paths[0], nil
	}
	st.pickFiles = func() ([]string, error) {
		return mygo.Dialog.Open(mygo.OpenDialogOptions{Multiple: true})
	}
	st.clip = systemClipboard
	app.Client.OnOpen(func() {
		go st.resync()
	})
	return st
}

func slicesClone[T any](in []T) []T {
	if len(in) == 0 {
		return nil
	}
	return append([]T(nil), in...)
}

func imageMapEqual(a, b map[string]ui.ImageSource) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if other, ok := b[k]; !ok || other != v {
			return false
		}
	}
	return true
}

func systemClipboard() ([]byte, []string) {
	clip := ui.Current().Clipboard()
	formats := clip.Formats()
	has := func(f transfer.Format) bool {
		for _, x := range formats {
			if x == f {
				return true
			}
		}
		return false
	}
	if has(transfer.FileList) {
		data := clip.Data(transfer.FileList, transfer.URIList)
		if paths, err := data.Files(); err == nil && len(paths) > 0 {
			return nil, paths
		}
	}
	if has(transfer.PNG) {
		data := clip.Data(transfer.PNG)
		if b, err := data.Read(transfer.PNG); err == nil && len(b) > 0 {
			return b, nil
		}
	}
	return nil, nil
}

func (s *session) dispatch(fn func()) {
	if s.post != nil {
		s.post(fn)
		return
	}
	s.app.Post(fn)
}

func (s *session) notify(msg string, isError bool) {
	if msg == "" {
		return
	}
	s.dispatch(func() {
		if s.ctx == nil {
			return
		}
		toast := ui.Toast{ID: "newsession", Title: msg}
		if isError {
			toast.Type = "error"
		}
		s.ctx.AddToast(toast)
	})
}

func startErrorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "CLONE_FAILED" {
			return strings.Replace(i18n.Peek("newsession.cloneFailed"), "%s", api.Message, 1)
		}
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
