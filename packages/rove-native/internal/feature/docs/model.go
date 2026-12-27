package docs

import (
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

const listPollMs = 5000
const historyPollMs = 5000
const followsPollMs = 5000

var (
	modelsMu  sync.Mutex
	models    = map[*state.App]*Model{}
	lastModel *Model
)

func tr(key string) string     { return i18n.T(key) }
func trPeek(key string) string { return i18n.Peek(key) }

func fill(msg, name, value string) string {
	return strings.ReplaceAll(msg, "{"+name+"}", value)
}

func fillMap(msg string, values map[string]string) string {
	for k, v := range values {
		msg = strings.ReplaceAll(msg, "{"+k+"}", v)
	}
	return msg
}

func isAPIError(err error, code string) bool {
	var api *bridge.APIError
	return err != nil && errors.As(err, &api) && api.Code == code
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	lastModel = m
	return m
}

func Register(r *feature.Registry) {
	r.AddFilesSection(feature.FilesSection{ID: "docs", View: func(app *state.App, taskID string) {
		m := modelFor(app)
		m.registry = r
		sectionView(app, m, taskID)
	}})
	r.AddPanel(feature.Panel{
		ID:    "doc",
		Title: docPanelTitle,
		Icon:  "file",
		View: func(app *state.App, reg *feature.Registry) {
			m := modelFor(app)
			m.registry = reg
			panelView(app, m)
		},
	})
}

func docPanelTitle() string {
	modelsMu.Lock()
	m := lastModel
	modelsMu.Unlock()
	if m == nil {
		return i18n.Peek("docs.title")
	}
	return m.activeTitle.Get()
}

type changeState struct {
	open    bool
	seen    bool
	loading bool
	failed  bool
	err     string
	data    *DocChanges
}

type historyState struct {
	versions []DocVersion
	loaded   bool
	loading  bool
	failed   bool
	err      string
	stale    bool
	timer    *time.Timer
	changes  map[int]*changeState
}

type followsState struct {
	sessions []DocSession
	loaded   bool
	loading  bool
	failed   bool
	err      string
	timer    *time.Timer
}

type docEntry struct {
	key          string
	taskID       string
	name         string
	source       docSource
	td           *textdoc.TextDoc
	shell        *editorui.Shell
	src          *editorui.SourceView
	rich         *editorui.RichView
	mode         string
	history      *historyState
	follows      *followsState
	noteOpen     bool
	noteWhere    *ui.Signal[string]
	noteBody     *ui.Signal[string]
	noteEditing  string
	notePlace    *NotePlace
	noteSending  bool
	noteStatus   string
	noteErr      string
	noteTarget   string
	noteRev      *ui.Signal[int]
	noteMenuOpen *ui.Signal[bool]
	followsOpen  *ui.Signal[bool]
	needFocus    bool
	sourceShown  bool
	readView     ui.Element
	rev          *ui.Signal[int]
}

func (e *docEntry) bump() { e.rev.Update(func(v int) int { return v + 1 }) }

type listState struct {
	taskID      string
	dir         string
	docs        []DocRow
	deleted     []ListedHistory
	loaded      bool
	loading     bool
	failed      bool
	err         string
	stale       bool
	notHere     bool
	open        bool
	deletedOpen bool
	timer       *time.Timer
	notice      string
	rev         *ui.Signal[int]
}

func (s *listState) bump() { s.rev.Update(func(v int) int { return v + 1 }) }

type Model struct {
	app      *state.App
	ctx      *ui.Context
	registry *feature.Registry
	drafts   *textdoc.Drafts
	notes    *noteStore

	lists  map[string]*listState
	docs   map[string]*docEntry
	active map[string]string

	activeTitle    *ui.Signal[string]
	sectionTask    string
	markdownSource bool

	notice      string
	noticeSeq   int
	noticeOpen  bool
	noticeTrash string
	noticeName  string

	newOpen *ui.Signal[bool]
	newName *ui.Signal[string]
	newErr  *ui.Signal[string]
	newBusy *ui.Signal[bool]
	newTask string

	renameOpen *ui.Signal[bool]
	renameName *ui.Signal[string]
	renameErr  *ui.Signal[string]
	renameBusy *ui.Signal[bool]
	renameTask string
	renameFrom string

	importOpen      *ui.Signal[bool]
	importPath      *ui.Signal[string]
	importName      *ui.Signal[string]
	importErr       *ui.Signal[string]
	importBusy      *ui.Signal[bool]
	importFiles     *ui.Signal[[]string]
	importFilesErr  *ui.Signal[string]
	importFilesLoad *ui.Signal[bool]
	importTask      string

	exportOpen    *ui.Signal[bool]
	exportTyped   *ui.Signal[string]
	exportErr     *ui.Signal[string]
	exportBusy    *ui.Signal[bool]
	exportPreview *ui.Signal[*DocExportPreview]
	exportFailed  *ui.Signal[string]
	exportLoading *ui.Signal[bool]
	exportTask    string
	exportName    string
	exportAsked   string
	exportTimer   *time.Timer
	exportGen     int

	shareOpen    *ui.Signal[bool]
	sharePreview *ui.Signal[*DocSharePreview]
	shareMade    *ui.Signal[*DocSharedPage]
	shareRev     *ui.Signal[string]
	shareErr     *ui.Signal[string]
	shareBusy    *ui.Signal[bool]
	shareFailed  *ui.Signal[string]
	shareLoading *ui.Signal[bool]
	shareTask    string
	shareName    string
}

func newModel(app *state.App) *Model {
	m := &Model{
		app: app, drafts: textdoc.NewDrafts(app.StateDir), notes: newNoteStore(app.StateDir),
		lists: map[string]*listState{}, docs: map[string]*docEntry{}, active: map[string]string{},
		activeTitle: ui.NewSignal(""),
		newOpen:     ui.NewSignal(false), newName: ui.NewSignal(""), newErr: ui.NewSignal(""), newBusy: ui.NewSignal(false),
		renameOpen: ui.NewSignal(false), renameName: ui.NewSignal(""), renameErr: ui.NewSignal(""), renameBusy: ui.NewSignal(false),
		importOpen: ui.NewSignal(false), importPath: ui.NewSignal(""), importName: ui.NewSignal(""), importErr: ui.NewSignal(""),
		importBusy: ui.NewSignal(false), importFiles: ui.NewSignalFunc([]string(nil), nil), importFilesErr: ui.NewSignal(""), importFilesLoad: ui.NewSignal(false),
		exportOpen: ui.NewSignal(false), exportTyped: ui.NewSignal(""), exportErr: ui.NewSignal(""), exportBusy: ui.NewSignal(false),
		exportPreview: ui.NewSignal[*DocExportPreview](nil), exportFailed: ui.NewSignal(""), exportLoading: ui.NewSignal(false),
		shareOpen: ui.NewSignal(false), sharePreview: ui.NewSignal[*DocSharePreview](nil), shareMade: ui.NewSignal[*DocSharedPage](nil),
		shareRev: ui.NewSignal(""), shareErr: ui.NewSignal(""), shareBusy: ui.NewSignal(false),
		shareFailed: ui.NewSignal(""), shareLoading: ui.NewSignal(false),
	}
	return m
}

func (m *Model) titleFor(taskID string) string {
	if name := m.active[taskID]; name != "" {
		return name
	}
	return trPeek("docs.title")
}

func (m *Model) docKey(taskID, name string) string { return taskID + "\x00" + name }

func (m *Model) listFor(taskID string) *listState {
	s := m.lists[taskID]
	if s == nil {
		s = &listState{taskID: taskID, open: true, rev: ui.NewSignal(0)}
		m.lists[taskID] = s
	}
	return s
}

func (m *Model) entryFor(taskID, name string) *docEntry {
	key := m.docKey(taskID, name)
	e := m.docs[key]
	if e != nil {
		return e
	}
	src := docSource{app: m.app, taskID: taskID, name: name}
	td := textdoc.New(m.app, src, m.drafts)
	e = &docEntry{
		key: key, taskID: taskID, name: name, source: src, td: td,
		shell:     editorui.NewShell(m.app, td, name),
		mode:      "read",
		noteWhere: ui.NewSignal(""), noteBody: ui.NewSignal(""),
		noteRev: ui.NewSignal(0), noteMenuOpen: ui.NewSignal(false), followsOpen: ui.NewSignal(false), rev: ui.NewSignal(0),
		history: &historyState{changes: map[int]*changeState{}},
		follows: &followsState{},
	}
	m.docs[key] = e
	return e
}

func (m *Model) sourceView(e *docEntry) *editorui.SourceView {
	if e.src == nil {
		e.src = editorui.NewSourceView(m.app, e.td, e.name)
	}
	return e.src
}

func (m *Model) richView(e *docEntry) *editorui.RichView {
	if e.rich == nil {
		rv := editorui.NewRichView(m.app, e.td, e.name)
		rv.OnSave = func() { e.td.SaveNow() }
		rv.OnNote = func() { openNoteForm(m.app, m, e) }
		rv.OnQuote = func() { m.quoteSelection(e) }
		rv.OnCopied = m.notify
		rv.Noted = func() []string {
			var out []string
			for _, note := range m.notes.get(e.key) {
				out = append(out, note.Text)
			}
			return out
		}
		e.rich = rv
	}
	return e.rich
}

func (m *Model) openDoc(taskID, name string, edit bool) {
	if taskID == "" || name == "" {
		return
	}
	e := m.entryFor(taskID, name)
	m.active[taskID] = name
	m.activeTitle.Set(name)
	if edit {
		e.mode = "edit"
	} else if e.mode == "" {
		e.mode = "read"
	}
	e.bump()
	m.app.RightPanel.Set("doc")
}

func (m *Model) closeDocPanel(taskID string) {
	name := m.active[taskID]
	if name == "" {
		return
	}
	e := m.entryFor(taskID, name)
	if e != nil {
		e.td.SetVisible(false)
		if e.history.timer != nil {
			e.history.timer.Stop()
			e.history.timer = nil
		}
		if e.follows.timer != nil {
			e.follows.timer.Stop()
			e.follows.timer = nil
		}
	}
}

func (m *Model) visibleList(taskID string) bool {
	return m.app.RightPanel.Peek() == "files" && m.app.Selected.Peek() == taskID && m.sectionTask == taskID
}

func (m *Model) wakeList(taskID string) {
	st := m.listFor(taskID)
	if !m.visibleList(taskID) {
		if st.timer != nil {
			st.timer.Stop()
			st.timer = nil
		}
		return
	}
	if !st.loaded && !st.loading {
		m.loadList(taskID, false)
	}
	m.scheduleList(taskID)
}

func (m *Model) scheduleList(taskID string) {
	st := m.listFor(taskID)
	if st.timer != nil {
		return
	}
	st.timer = time.AfterFunc(listPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			st.timer = nil
			if !m.visibleList(taskID) {
				return
			}
			m.loadList(taskID, false)
			m.scheduleList(taskID)
		})
	})
}

func notHere(err error) bool {
	var api *bridge.APIError
	if !errors.As(err, &api) {
		return false
	}
	switch api.Code {
	case "DOC_NO_PROJECT", "DOC_UNSUPPORTED", "UNKNOWN_OP", "UNKNOWN_VERB":
		return true
	}
	return false
}

func (m *Model) loadList(taskID string, force bool) {
	st := m.listFor(taskID)
	if st.loading {
		return
	}
	st.loading = true
	if !st.loaded {
		st.failed = false
		st.err = ""
	} else {
		st.stale = false
	}
	st.bump()
	go func() {
		list, err := fetchList(m.app, taskID)
		var history []ListedHistory
		var histErr error
		if err == nil {
			history, histErr = fetchHistoryAll(m.app, taskID)
		}
		m.app.Post(func() {
			st.loading = false
			if err != nil {
				if notHere(err) {
					st.notHere = true
					st.bump()
					return
				}
				st.err = docErrorText(err)
				if !st.loaded {
					st.failed = true
				} else {
					st.stale = true
				}
				st.bump()
				return
			}
			st.notHere = false
			st.failed = false
			st.err = ""
			st.stale = false
			st.loaded = true
			st.dir = list.Dir
			st.docs = list.Docs
			if histErr == nil {
				var deleted []ListedHistory
				for _, row := range history {
					if row.Deleted && row.Text != nil {
						deleted = append(deleted, row)
					}
				}
				st.deleted = deleted
			}
			st.bump()
		})
	}()
}

func (m *Model) entryVisible(e *docEntry) bool {
	return m.app.RightPanel.Peek() == "doc" && m.app.Selected.Peek() == e.taskID && m.active[e.taskID] == e.name
}

func (m *Model) loadHistory(e *docEntry, force bool) {
	h := e.history
	if h.loading {
		return
	}
	h.loading = true
	if !h.loaded {
		h.failed = false
		h.err = ""
	}
	e.bump()
	go func() {
		doc, err := fetchHistory(m.app, e.taskID, e.name)
		m.app.Post(func() {
			h.loading = false
			if err != nil {
				h.err = docErrorText(err)
				if !h.loaded {
					h.failed = true
				} else {
					h.stale = true
				}
				e.bump()
				return
			}
			h.loaded = true
			h.failed = false
			h.err = ""
			h.stale = false
			h.versions = doc.Versions
			e.bump()
		})
	}()
}

func (m *Model) scheduleHistory(e *docEntry) {
	h := e.history
	if h.timer != nil {
		return
	}
	h.timer = time.AfterFunc(historyPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			h.timer = nil
			if e.mode != "history" || !m.entryVisible(e) {
				return
			}
			m.loadHistory(e, false)
			m.scheduleHistory(e)
		})
	})
}

func (m *Model) loadFollows(e *docEntry, force bool) {
	f := e.follows
	if f.loading {
		return
	}
	f.loading = true
	e.bump()
	go func() {
		sessions, err := fetchFollows(m.app, e.taskID, e.name)
		m.app.Post(func() {
			f.loading = false
			if err != nil {
				f.err = docErrorText(err)
				if !f.loaded {
					f.failed = true
				}
				e.bump()
				return
			}
			f.loaded = true
			f.failed = false
			f.err = ""
			f.sessions = sessions
			e.bump()
		})
	}()
}

func (m *Model) scheduleFollows(e *docEntry) {
	f := e.follows
	if f.timer != nil {
		return
	}
	f.timer = time.AfterFunc(followsPollMs*time.Millisecond, func() {
		m.app.Post(func() {
			f.timer = nil
			if !m.entryVisible(e) {
				return
			}
			m.loadFollows(e, false)
			m.scheduleFollows(e)
		})
	})
}

func (m *Model) toastContext() *ui.Context {
	if m.ctx != nil {
		return m.ctx
	}
	return ui.Current()
}

func (m *Model) notify(msg string) { kit.Toast(m.toastContext(), "", msg) }

func (m *Model) fail(err error) { kit.Toast(m.toastContext(), "error", docErrorText(err)) }

func (m *Model) notifyAction(msg, label string, action func()) {
	kit.ToastAction(m.toastContext(), "", msg, label, action)
}

func (m *Model) loadChanges(e *docEntry, version DocVersion, from *int) {
	cs := e.history.changes[version.ID]
	if cs == nil {
		cs = &changeState{}
		e.history.changes[version.ID] = cs
	}
	if cs.loading {
		return
	}
	cs.seen = true
	cs.loading = true
	cs.failed = false
	e.bump()
	go func() {
		data, err := fetchChanges(m.app, e.taskID, e.name, from, version.ID)
		m.app.Post(func() {
			cs.loading = false
			if err != nil {
				cs.failed = true
				cs.err = docErrorText(err)
				e.bump()
				return
			}
			cs.data = &data
			e.bump()
		})
	}()
}
