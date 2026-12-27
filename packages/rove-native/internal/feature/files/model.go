package files

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"path/filepath"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/feature"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
	"rove-native/internal/webview"
)

const (
	pollEvery        = 3 * time.Second
	searchDebounce   = 120 * time.Millisecond
	touchThrottle    = 500 * time.Millisecond
	maxMarkdownChars = 512 << 10
)

type panelKind int

const (
	panelNone panelKind = iota
	panelFiles
	panelChanges
)

type loadState int

const (
	loadIdle loadState = iota
	loadLoading
	loadReady
	loadFailed
)

type contentKind int

const (
	contentText contentKind = iota
	contentMarkdown
	contentImage
	contentHint
	contentError
	contentVideo
	contentPDF
	contentAudio
)

type contentResult struct {
	kind      contentKind
	hint      hintKind
	fromImage bool
	unchanged bool
	text      string
	rev       string
	size      int64
	img       ui.ImageSource
	imgW      int
	imgH      int
	videoPath string
	tempDir   string
	encoding  string
	fullPath  string
	errMsg    string
	decodeErr bool
}

type fileContent struct {
	path           string
	seq            int
	mode           int
	editable       bool
	dirty          bool
	saving         bool
	saveErr        string
	locked         bool
	conflict       *saveConflict
	held           bool
	wired          bool
	applying       bool
	editOff        func()
	editTimer      func()
	draftTimer     func()
	busy           bool
	loading        bool
	ready          bool
	kind           contentKind
	hint           hintKind
	fromImg        bool
	size           int64
	text           string
	rev            string
	errMsg         string
	decodeErr      bool
	refErr         string
	editor         *editor.State
	img            ui.ImageSource
	imgW           int
	imgH           int
	placeLine      int
	revealLine     int
	preview        *feature.Preview
	video          *ui.VideoPlayer
	diffBaseLoaded bool
	web            *mygo.WebView
	webDir         string
	encoding       string
	fullPath       string
	epoch          int
	mediaGen       int
	diffSig        string
	diffSeq        int
	pickSig        *ui.Signal[string]
}

type session struct {
	id  string
	rev *ui.Signal[int]

	filesState loadState
	filesBusy  bool
	filesErr   string
	filesKey   string
	filesGone  string
	remaking   bool
	files      []string
	filesTrunc bool
	index      treeIndex
	expanded   map[string]bool
	treeOpen   bool
	treeSel    string

	query         *ui.Signal[string]
	find          findState
	searchSeq     int
	searchCancel  func()
	searchHits    []findHit
	searchErr     string
	searchLoading bool

	contentHits    []searchFile
	contentEnd     *searchEnd
	contentRunning bool
	contentErr     string
	contentSeq     int
	contentCase    bool
	contentWord    bool
	contentRegex   bool
	contentClosed  map[string]bool
	revealLine     int

	overlapOffset  int
	overlapBusy    bool
	overlapLoaded  bool
	overlapErr     bool
	overlapFailed  int
	overlapMatches []overlapMatch
	overlapCount   int
	overlapPeers   int
	overlapStale   bool
	overlapSig     string

	opened     string
	locatePath string
	content    *fileContent

	diffBusy    bool
	diffLoaded  bool
	diffErr     string
	diffNotRepo bool
	base        string
	diffRows    []diffFileRow
	diffSig     string
	fileStates  map[string]fileState

	scope  *ui.Signal[int]
	ws     *ui.Signal[bool]
	docSig string

	doc         docView
	docSeq      int
	docList     *ui.ListElement[docItem, string]
	foldChoice  map[string]bool
	marks       map[string]string
	blockStates map[string]*blockState
	pickedBase  string
	turnPick    int
	turnShown   *turnInfo

	dui diffUI

	menuOpen  *ui.Signal[bool]
	menuPanel *ui.Signal[int]
	refQuery  *ui.Signal[string]
	refsBusy  bool
	refsErr   string
	refs      *diffRefsReply

	searchQuery *ui.Signal[string]
	diffHits    []docHit
	diffAt      int

	notes       []diffComment
	notesBusy   bool
	notesLoaded bool
	notesErr    string

	background *backgroundPane
	sending    bool
	notice     string
	noticeErr  bool
	trayOpen   *ui.Signal[bool]
	pick       *notePick

	root          string
	recent        []string
	fileNotice    string
	fileNoticeErr bool
	mdFind        *ui.Signal[bool]
	mdQuery       *ui.Signal[string]
	mdMatch       *ui.Signal[int]

	prReading    bool
	prNone       bool
	prReadBranch string
	prReadAt     time.Time

	checksBusy    bool
	checksLoaded  bool
	checks        *prChecksReply
	checksErr     string
	checksOpen    *ui.Signal[bool]
	checksTouched bool
	logs          map[string]*checkLog
}

type Model struct {
	app *state.App
	ctx *ui.Context
	reg *feature.Registry

	sessions     map[string]*session
	noteDrafts   map[string]*noteDraft
	draftSeq     int
	fileDrafts   map[string]*fileDraft
	draftsFile   string
	draftsOnDisk []byte
	recent       []recentOf
	recentFile   string
	dataDir      string
	picked       map[string]string
	pickedFile   string
	modes        map[string]int
	modesFile    string
	places       map[string]int
	placesFile   string
	lastCtx      *ui.Context
	taskID       string
	panel        panelKind

	pollCancel func()
	polling    bool
	lastTouch  time.Time

	post            func(func())
	requestProgress func(ctx context.Context, op string, args any, out any, progress func(json.RawMessage)) error
	runAsync        func(work func() error, done func(error))

	overlapCache map[string]overlapCacheRow
	views        webview.Host

	cmp *compareState

	saved diffSaved

	edTheme *editor.Theme
	mdOpts  markdown.Options
}

var lastApp *state.App

var titleTick = ui.NewSignal(0)

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = New(app)
		if dir := userDataDir(app); dir != "" {
			m.dataDir = dir
			m.loadDrafts(filepath.Join(dir, "file-drafts.json"))
			m.loadRecent(filepath.Join(dir, "recent-files.json"))
			m.loadPicked(dir)
			m.restoreSaved()
		}
		mygo.App.OnBeforeQuit(func(*mygo.QuitEvent) { m.keepOpenDrafts() })
		models[app] = m
	}
	return m
}

func New(app *state.App) *Model {
	m := &Model{app: app, sessions: map[string]*session{}, noteDrafts: map[string]*noteDraft{}, fileDrafts: map[string]*fileDraft{}, picked: map[string]string{}, modes: map[string]int{}, places: map[string]int{}, overlapCache: map[string]overlapCacheRow{}}
	m.setPalettes(app.Palettes.Peek())
	m.restoreSaved()
	app.Client.OnOpen(func() { m.dispatch(func() { m.reconnected() }) })
	return m
}

func (m *Model) dispatch(fn func()) {
	if m.post != nil {
		m.post(fn)
		return
	}
	m.app.Post(fn)
}

func (m *Model) async(work func() error, done func(error)) {
	if m.runAsync != nil {
		m.runAsync(work, done)
		return
	}
	go func() {
		err := work()
		m.dispatch(func() { done(err) })
	}()
}

func (m *Model) do(op string, args any, out any) error {
	return kit.Call(m.app, 20*time.Second, op, args, out)
}

func (m *Model) doProgress(op string, args any, out any, progress func(json.RawMessage)) error {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if m.requestProgress != nil {
		return m.requestProgress(ctx, op, args, out, progress)
	}
	return m.app.Client.RequestProgress(ctx, op, args, out, progress)
}

func (m *Model) session(id string) *session {
	s := m.sessions[id]
	if s == nil {
		s = &session{
			id:          id,
			recent:      m.recentFor(id).Files,
			rev:         ui.NewSignal(0),
			query:       ui.NewSignal(""),
			scope:       ui.NewSignal(scopeWorking),
			ws:          ui.NewSignal(false),
			menuOpen:    ui.NewSignal(false),
			menuPanel:   ui.NewSignal(panelScopes),
			refQuery:    ui.NewSignal(""),
			searchQuery: ui.NewSignal(""),
			trayOpen:    ui.NewSignal(false),
			mdFind:      ui.NewSignal(false),
			mdQuery:     ui.NewSignal(""),
			mdMatch:     ui.NewSignal(0),
			checksOpen:  ui.NewSignal(false),
			logs:        map[string]*checkLog{},
			expanded:    map[string]bool{},
			treeOpen:    true,
			fileStates:  map[string]fileState{},
			foldChoice:  map[string]bool{},
			marks:       map[string]string{},
			blockStates: map[string]*blockState{},
			background:  newBackgroundPane(),
		}
		m.seedSession(s)
		for _, dir := range m.recentFor(id).Expanded {
			s.expanded[dir] = true
		}
		m.sessions[id] = s
	}
	return s
}

func (m *Model) bump(s *session) {
	titleTick.Set(titleTick.Peek() + 1)
	if s != nil {
		s.rev.Update(func(v int) int { return v + 1 })
	}
}

func contentHash(parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

func (m *Model) newCodeState(path, text, label string) *editor.State {
	buf := editor.NewBuffer(text)
	if l := editor.LanguageFor(path); l != nil {
		buf.SetLanguage(l)
	}
	return &editor.State{
		Buffer:        buf,
		ReadOnly:      true,
		SoftWrap:      true,
		LineNumbers:   editor.LineNumbersOn,
		Font:          editor.Font{Family: theme.MonoFont, Size: m.monoSize()},
		LineHeight:    1.6,
		GutterPadding: 12,
		Theme:         m.edTheme,
		Label:         label,
	}
}

func (m *Model) uiFont() float64 {
	if m.app == nil {
		return 14
	}
	return m.app.Prefs.Peek().UIFontSize
}

func (m *Model) monoSize() float32 {
	return theme.Type(m.uiFont).Mono()
}

func (m *Model) bodySize() float32 {
	return theme.Type(m.uiFont).Body()
}

func (m *Model) prefsChanged() {
	m.setPalettes(m.app.Palettes.Peek())
	for _, s := range m.sessions {
		if s.content != nil && s.content.editor != nil {
			s.content.editor.Font.Family = theme.MonoFont
			s.content.editor.Font.Size = m.monoSize()
			s.content.editor.Refresh()
		}
		for _, bs := range s.blockStates {
			bs.st.Font.Family = theme.MonoFont
			bs.st.Font.Size = m.monoSize()
			bs.st.Refresh()
		}
		if s.content != nil && (s.content.kind == contentMarkdown || s.content.kind == contentText) {
			m.bump(s)
		}
	}
}

func (m *Model) setPalettes(p theme.Palettes) {
	m.edTheme = editorTheme(p)
	md := theme.MarkdownTheme(p.Light, p.Dark)
	md.FontSize = m.bodySize()
	m.mdOpts = markdown.Options{Theme: md}
	if m.taskID == "" {
		return
	}
	s := m.sessions[m.taskID]
	if s == nil {
		return
	}
	if s.content != nil && s.content.editor != nil {
		s.content.editor.Theme = m.edTheme
		s.content.editor.Refresh()
	}
	for _, bs := range s.blockStates {
		bs.st.Theme = m.edTheme
		bs.st.Refresh()
	}
}

func taskStamp(app *state.App) string {
	t, ok := app.SelectedTask()
	if !ok {
		return ""
	}
	act := ""
	if t.Activity != nil {
		act = t.Activity.State
	}
	rs := ""
	if t.RowStatus != nil {
		rs = t.RowStatus.Kind + "/" + t.RowStatus.Reason
	}
	return t.ID + "|" + t.UpdatedAt + "|" + act + "|" + rs
}

func (m *Model) focus(id string, kind panelKind) {
	if m.taskID != id {
		m.leave(m.sessions[m.taskID])
		m.lastTouch = time.Time{}
	}
	m.panel = kind
	m.taskID = id
	if id == "" {
		m.stopPoll()
		return
	}
	s := m.session(id)
	switch kind {
	case panelFiles:
		m.ensureTree(s)
		m.ensureDiffFiles(s)
		m.ensureChecks(s)
		m.filesTick(s)
		if s.opened != "" {
			m.refreshContent(s)
		}
	case panelChanges:
		m.ensureDiffFiles(s)
		m.ensureDoc(s)
		m.ensureNotes(s)
	}
	m.startPoll()
}

func (m *Model) panelClosed(c *ui.Context) {
	if c == nil || m.ctx != c {
		return
	}
	m.lastCtx = c
	m.leave(m.sessions[m.taskID])
	if s := m.sessions[m.taskID]; s != nil {
		m.keepSession(s)
	}
	m.stopPoll()
	m.panel = panelNone
	m.taskID = ""
	for _, s := range m.sessions {
		if s.searchCancel != nil {
			s.searchCancel()
			s.searchCancel = nil
		}
	}
	m.ctx = nil
}

func (m *Model) startPoll() {
	if m.polling {
		return
	}
	m.polling = true
	m.schedulePoll()
}

func (m *Model) schedulePoll() {
	if m.ctx == nil || !m.polling {
		m.polling = false
		return
	}
	if m.pollCancel != nil {
		m.pollCancel()
	}
	m.pollCancel = m.ctx.After(pollEvery, m.pollTick)
}

func (m *Model) stopPoll() {
	m.polling = false
	if m.pollCancel != nil {
		m.pollCancel()
		m.pollCancel = nil
	}
}

func (m *Model) pollTick() {
	m.pollCancel = nil
	if m.ctx == nil || m.panel == panelNone || m.taskID == "" {
		m.polling = false
		return
	}
	if m.app.IsOpen() {
		s := m.session(m.taskID)
		switch m.panel {
		case panelFiles:
			m.loadTree(s, false)
			m.loadDiffFiles(s, false)
			m.refreshContent(s)
			m.filesTick(s)
			if s.background.mounted > 0 {
				m.loadBackground(s, false)
			}
			m.readPR(s)
		case panelChanges:
			m.loadDiffFiles(s, false)
			m.refreshDoc(s)
		}
	}
	m.schedulePoll()
}

func (m *Model) touched() {
	if m.ctx == nil || m.taskID == "" || m.panel == panelNone {
		return
	}
	now := m.ctx.Now()
	if !m.lastTouch.IsZero() && now.Sub(m.lastTouch) < touchThrottle {
		return
	}
	m.lastTouch = now
	s := m.session(m.taskID)
	switch m.panel {
	case panelFiles:
		m.loadTree(s, false)
		m.loadDiffFiles(s, true)
		m.loadChecks(s, false)
		m.readPR(s)
		m.refreshContent(s)
		m.refreshSearch(s, true)
	case panelChanges:
		m.loadDiffFiles(s, true)
		m.requestDoc(s, true)
		m.loadNotes(s)
	}
}

func (m *Model) reconnected() {
	if m.ctx == nil || m.taskID == "" || m.panel == panelNone {
		return
	}
	s := m.session(m.taskID)
	switch m.panel {
	case panelFiles:
		m.loadTree(s, s.filesState != loadReady)
		m.loadDiffFiles(s, false)
		m.refreshContent(s)
	case panelChanges:
		m.loadDiffFiles(s, false)
		m.requestDoc(s, s.doc.kind != "")
	}
}
