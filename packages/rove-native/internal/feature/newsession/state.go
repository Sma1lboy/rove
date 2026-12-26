package newsession

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"maps"
	"os"
	"path/filepath"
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

type persisted struct {
	Draft           string                `json:"draft"`
	Worktree        *bool                 `json:"worktree,omitempty"`
	PreferredEngine string                `json:"preferredEngine,omitempty"`
	EngineSets      map[string]enginePins `json:"engineSets,omitempty"`
	AutoMachine     *bool                 `json:"autoMachine,omitempty"`
	Attachments     []attachment          `json:"attachments,omitempty"`
}

func defaultStateFile() (string, error) {
	if path := os.Getenv("ROVE_NATIVE_NEW_SESSION_STATE"); path != "" {
		return path, nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "new-session.json"), nil
}

var stateFileMu sync.Mutex

func newStateFile() (string, error) {
	stateFileMu.Lock()
	defer stateFileMu.Unlock()
	return stateFile()
}

var stateFile = defaultStateFile

var persistMu sync.Mutex

func loadPersisted() persisted {
	out := persisted{}
	path, err := newStateFile()
	if err != nil {
		return out
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	if json.Unmarshal(data, &out) != nil {
		return persisted{}
	}
	return out
}

func writePersisted(p persisted) {
	path, err := newStateFile()
	if err != nil {
		log.Printf("[rove-native] new-session state path: %v", err)
		return
	}
	data, err := json.Marshal(p)
	if err != nil {
		return
	}
	persistMu.Lock()
	defer persistMu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		log.Printf("[rove-native] new-session state dir: %v", err)
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		log.Printf("[rove-native] new-session state save: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("[rove-native] new-session state rename: %v", err)
	}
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
	forkOf       *ui.Signal[string]
	runAgain     *ui.Signal[string]
	runCount     *ui.Signal[int]
	rerun        *ui.Signal[rerunBrief]
	setsPicked   *ui.Signal[map[string]enginePins]
	shellOn      *ui.Signal[bool]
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
		github:         ui.NewSignalFunc(githubRepos{}, func(a, b githubRepos) bool { return a.Loaded == b.Loaded && slicesEqual(a.Repos, b.Repos) }),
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
		forkOf:         ui.NewSignal(""),
		runAgain:       ui.NewSignal(""),
		runCount:       ui.NewSignal(1),
		rerun:          ui.NewSignal(rerunBrief{}),
		setsPicked:     ui.NewSignalFunc(map[string]enginePins{}, equalSets),
		shellOn:        ui.NewSignal(false),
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

func slicesEqual[T comparable](a, b []T) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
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

func slicesContains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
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

func (s *session) resync() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	var machinesReply struct {
		Machines  []machineRow `json:"machines"`
		Sandboxes []string     `json:"sandboxes"`
	}
	machinesErr := s.request(ctx, "machines.list", nil, &machinesReply)
	cancel()
	if machinesErr == nil {
		s.dispatch(func() {
			s.machines.Set(machinesReply.Machines)
			s.sandboxes.Set(machinesReply.Sandboxes)
			s.loadedMachines.Set(true)
			s.pruneMachines()
		})
	} else {
		log.Printf("[rove-native] machines.list: %v", machinesErr)
	}
	s.dispatch(func() {
		s.repProbed = map[string]bool{}
		s.engProbed = map[string]bool{}
		s.syncGen.Set(s.syncGen.Peek() + 1)
	})
	s.loadEngines()
	s.loadRepos()
	s.loadHome()
	s.loadGithub()
}

func (s *session) loadEngines() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Engines   []engineRow `json:"engines"`
		Preferred string      `json:"preferred"`
	}
	if err := s.request(ctx, "engines.list", nil, &reply); err != nil {
		log.Printf("[rove-native] engines.list: %v", err)
		return
	}
	for i := range reply.Engines {
		e := &reply.Engines[i]
		if e.Name == "" {
			e.Name = e.ID
		}
		if e.Icon != nil {
			e.SVG, e.Img = parseEngineIcon(e.Icon)
		}
	}
	s.dispatch(func() {
		s.engines.Set(reply.Engines)
		s.loadedEngines.Set(true)
		if s.preferred.Peek() == "" && reply.Preferred != "" {
			s.preferred.Set(reply.Preferred)
		}
	})
}

func (s *session) cancelAction(app *appstate.App) {
	if s.busyFlag {
		return
	}
	s.forkOf.Set("")
	s.runAgain.Set("")
	s.runCount.Set(1)
	s.rerun.Set(rerunBrief{})
	s.prompt.Set("")
	s.attachments.Set(nil)
	s.clearError()
	s.save()
	app.Page.Set("")
}

func (s *session) loadRepos() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		Repos []string `json:"repos"`
	}
	if err := s.request(ctx, "repos.list", nil, &reply); err != nil {
		log.Printf("[rove-native] repos.list: %v", err)
		return
	}
	s.dispatch(func() {
		s.reposSaved.Set(reply.Repos)
		s.loadedRepos.Set(true)
		s.probeRepos(s.repoPicked.Peek())
	})
}

func (s *session) loadHome() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var reply fsListing
	if err := s.request(ctx, "fs.subdirs", map[string]any{"path": "~/"}, &reply); err != nil {
		log.Printf("[rove-native] fs.subdirs: %v", err)
		return
	}
	if reply.Home != "" {
		s.dispatch(func() { s.home.Set(reply.Home) })
	}
}

func (s *session) loadGithub() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Repos  []githubRepo `json:"repos"`
		Reason string       `json:"reason"`
	}
	if err := s.request(ctx, "github.repos", nil, &reply); err != nil {
		s.dispatch(func() { s.github.Set(githubRepos{Loaded: true}) })
		return
	}
	s.dispatch(func() { s.github.Set(githubRepos{Repos: reply.Repos, Loaded: true}) })
}

func (s *session) pruneMachines() {
	m := s.machine.Peek()
	if m != "" {
		found := false
		for _, row := range s.machines.Peek() {
			if row.Alias == m {
				found = true
				break
			}
		}
		if !found {
			s.machine.Set("")
			s.remotePick.Set(remotePickState{})
			s.remoteBase.Set("")
		}
	}
	if s.sandbox.Peek() && !slicesContains(s.sandboxes.Peek(), "e2b") {
		s.sandbox.Set(false)
	}
	if s.autoMachine.Peek() && len(s.machines.Peek()) == 0 && len(s.sandboxes.Peek()) == 0 {
		s.autoMachine.Set(false)
	}
}

func (s *session) probeRepos(paths []string) {
	for _, p := range paths {
		if p == "" || s.probed[p] {
			continue
		}
		s.probed[p] = true
		path := p
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var res probeResult
			err := s.request(ctx, "repo.probe", map[string]any{"path": path}, &res)
			s.dispatch(func() {
				if err != nil {
					delete(s.probed, path)
					return
				}
				s.setProbe(path, res)
			})
		}()
	}
}

func (s *session) probeRemote(machine, path string) {
	if machine == "" || path == "" {
		return
	}
	key := machine + "\x00" + path
	if s.probed[key] {
		return
	}
	s.probed[key] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var res probeResult
		err := s.request(ctx, "repo.probe", map[string]any{"machine": machine, "path": path}, &res)
		s.dispatch(func() {
			if err != nil {
				delete(s.probed, key)
				return
			}
			s.setProbe(key, res)
		})
	}()
}

func (s *session) setProbe(key string, res probeResult) {
	next := maps.Clone(s.probes.Peek())
	if next == nil {
		next = map[string]probeResult{}
	}
	next[key] = res
	s.probes.Set(next)
}

func (s *session) ensureRemoteMachine(machine string) {
	if machine == "" {
		s.ensureRemoteRepos("local")
		return
	}
	s.ensureRemoteRepos(machine)
	s.ensureRemoteEngines(machine)
}

func (s *session) ensureRemoteRepos(machine string) {
	if machine == "" || s.repProbed[machine] {
		return
	}
	s.repProbed[machine] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Repos   []remoteRepo `json:"repos"`
			Reason  string       `json:"reason"`
			Message string       `json:"message"`
		}
		state := remoteRepoList{Loaded: true}
		if err := s.request(ctx, "machines.repos", map[string]any{"machine": machine}, &reply); err != nil {
			state.Failed = startErrorText(err)
		} else {
			state.Repos = reply.Repos
			state.Reason = reply.Reason
			state.Message = reply.Message
		}
		s.dispatch(func() {
			next := maps.Clone(s.repoLists.Peek())
			if next == nil {
				next = map[string]remoteRepoList{}
			}
			next[machine] = state
			s.repoLists.Set(next)
			s.applyCarry(machine, state, next)
		})
	}()
}

func (s *session) applyCarry(machine string, state remoteRepoList, all map[string]remoteRepoList) {
	if s.carryFrom == "" {
		return
	}
	from := s.carryFrom
	fromState, okFrom := all[from]
	if from == machine || !okFrom || !fromState.Loaded || !state.Loaded {
		return
	}
	if repoListProblem(fromState) != "" || repoListProblem(state) != "" {
		s.carryFrom = ""
		s.carryRef = ""
		return
	}
	if !s.remotePick.Peek().Set {
		s.remotePick.Set(carriedPick(s.carryRef, fromState.Repos, state.Repos))
	}
	s.carryFrom = ""
	s.carryRef = ""
}

func repoListProblem(st remoteRepoList) string {
	if st.Failed != "" {
		return st.Failed
	}
	return st.Reason
}

func (s *session) ensureRemoteEngines(machine string) {
	if machine == "" || s.engProbed[machine] {
		return
	}
	s.engProbed[machine] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Engines []remoteEngine `json:"engines"`
		}
		if err := s.request(ctx, "machines.engines", map[string]any{"machine": machine}, &reply); err != nil {
			s.dispatch(func() { delete(s.engProbed, machine) })
			return
		}
		s.dispatch(func() {
			next := maps.Clone(s.remoteEngines.Peek())
			if next == nil {
				next = map[string][]remoteEngine{}
			}
			next[machine] = reply.Engines
			s.remoteEngines.Set(next)
		})
	}()
}

func (s *session) snapshotPersisted() persisted {
	wt := s.worktree.Peek()
	auto := s.autoMachine.Peek()
	return persisted{
		Draft:           s.prompt.Peek(),
		Worktree:        &wt,
		PreferredEngine: s.preferred.Peek(),
		EngineSets:      maps.Clone(s.savedSets),
		AutoMachine:     &auto,
		Attachments:     slicesClone(s.attachments.Peek()),
	}
}

func (s *session) save() {
	writePersisted(s.snapshotPersisted())
}

func (s *session) markDirty() {
	s.saveDirty = true
	if s.saveCancel != nil {
		s.saveCancel()
	}
	if s.ctx != nil {
		s.saveCancel = s.ctx.After(300*time.Millisecond, func() {
			s.saveCancel = nil
			if s.saveDirty {
				s.saveDirty = false
				s.save()
			}
		})
	}
}

func (s *session) flushSave() {
	if s.saveCancel != nil {
		s.saveCancel()
		s.saveCancel = nil
	}
	if s.saveDirty {
		s.saveDirty = false
		s.save()
	}
}

func (s *session) remoteProblem(machine string, st remoteRepoList) string {
	failed := func(detail string) string {
		return replace2(i18n.Peek("newsession.remoteFailed"), machine, detail)
	}
	if st.Failed != "" {
		return failed(st.Failed)
	}
	var key, msg string
	switch st.Reason {
	case "":
		return ""
	case "offline":
		key = "newsession.remoteOffline"
	case "outdated":
		key = "newsession.remoteOutdated"
	default:
		msg = st.Message
		if msg == "" {
			msg = st.Reason
		}
		return failed(msg)
	}
	return strings.Replace(i18n.Peek(key), "%s", machine, 1)
}
