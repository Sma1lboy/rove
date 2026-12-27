package kanban

import (
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/mods"
	"rove-native/internal/state"
)

const (
	pollEvery  = 5 * time.Second
	boardFresh = 3 * time.Second
)

type Issue struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Status  string `json:"status"`
	Created string `json:"created"`
	Body    string `json:"body"`
	TaskID  string `json:"taskId,omitempty"`
}

type Board struct {
	RepoRoot  string  `json:"repoRoot"`
	Exists    bool    `json:"exists"`
	NextID    int     `json:"nextId"`
	Issues    []Issue `json:"issues"`
	Skipped   int     `json:"skipped"`
	ReadError string  `json:"-"`
}

type EventRow struct {
	Kind string  `json:"kind"`
	At   float64 `json:"at"`
	Tail string  `json:"tail"`
}

type ReposReply struct {
	Repos []string `json:"repos"`
}

type DragCard struct {
	ID int
}

type Model struct {
	app     *state.App
	ctx     *ui.Context
	loading map[string]bool
	editing map[int]bool
	lastErr string
	reload  bool
	loadAt  time.Time

	drafts     map[string]formDraft
	create     bool
	issue      Issue
	drawerRepo string
	drawerKey  string
	drawerBase formDraft
	drawerLive bool
	deleteRepo string
	saved      map[string]enginePins
	cards      map[int]ui.Element

	Boards       *ui.Signal[[]Board]
	BoardsLoaded *ui.Signal[bool]
	Stale        *ui.Signal[bool]

	ActiveRepo *ui.Signal[string]
	Selected   *ui.Signal[int]

	Engines   *ui.Signal[[]EngineRow]
	Preferred *ui.Signal[string]
	Picked    *ui.Signal[map[string]enginePins]

	DrawerOpen    *ui.Signal[bool]
	DrawerErr     *ui.Signal[string]
	DrawerBusy    *ui.Signal[bool]
	Uploading     *ui.Signal[int]
	FormTitle     *ui.Signal[string]
	FormBody      *ui.Signal[string]
	FormStatus    *ui.Signal[string]
	FormEngine    *ui.Signal[string]
	FormPlacement *ui.Signal[string]
	FormJump      *ui.Signal[bool]

	Events       *ui.Signal[[]EventRow]
	EventsFor    *ui.Signal[string]
	EventsLoaded *ui.Signal[bool]
	EventsErr    *ui.Signal[string]

	DeleteOpen  *ui.Signal[bool]
	DeleteIssue *ui.Signal[*Issue]
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID: "kanban", Title: func() string { return i18n.Peek("kanban.title") }, Icon: "layout-kanban", View: View,
		Visible: func(app *state.App) bool { return mods.Installed(app, "kanban") },
	})
	RegisterIssues(r)
}

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

func newModel(app *state.App) *Model {
	m := &Model{
		app:           app,
		loading:       map[string]bool{},
		editing:       map[int]bool{},
		drafts:        map[string]formDraft{},
		saved:         readEngineSets(app),
		cards:         map[int]ui.Element{},
		Boards:        ui.NewSignalFunc([]Board(nil), func(a, b []Board) bool { return reflect.DeepEqual(a, b) }),
		BoardsLoaded:  ui.NewSignal(false),
		Stale:         ui.NewSignal(false),
		ActiveRepo:    ui.NewSignal(""),
		Selected:      ui.NewSignal(0),
		Engines:       ui.NewSignalFunc([]EngineRow(nil), nil),
		Preferred:     ui.NewSignal(""),
		Picked:        ui.NewSignalFunc(map[string]enginePins(nil), nil),
		DrawerOpen:    ui.NewSignal(false),
		DrawerErr:     ui.NewSignal(""),
		DrawerBusy:    ui.NewSignal(false),
		Uploading:     ui.NewSignal(0),
		FormTitle:     ui.NewSignal(""),
		FormBody:      ui.NewSignal(""),
		FormStatus:    ui.NewSignal("open"),
		FormEngine:    ui.NewSignal(""),
		FormPlacement: ui.NewSignal("worktree"),
		FormJump:      ui.NewSignal(false),
		Events:        ui.NewSignalFunc([]EventRow(nil), nil),
		EventsFor:     ui.NewSignal(""),
		EventsLoaded:  ui.NewSignal(false),
		EventsErr:     ui.NewSignal(""),
		DeleteOpen:    ui.NewSignal(false),
		DeleteIssue:   ui.NewSignal[*Issue](nil),
	}
	app.Client.OnOpen(func() {
		app.Post(func() {
			if app.Page.Peek() == "kanban" {
				m.Enter()
			}
		})
	})
	return m
}

func (m *Model) Enter() {
	m.loadEngines()
	m.loadBoards()
}

func (m *Model) begin(key string) bool {
	if m.loading[key] {
		return false
	}
	m.loading[key] = true
	return true
}

func (m *Model) end(key string) { delete(m.loading, key) }

func (m *Model) claimIssue(id int) bool {
	if m.editing[id] {
		return false
	}
	m.editing[id] = true
	return true
}

func (m *Model) releaseIssue(id int) { delete(m.editing, id) }

func (m *Model) loadEngines() {
	if !m.begin("engines") {
		return
	}
	kit.Go(m.app, 15*time.Second, "engines.list", map[string]any{}, func(reply EngineList, err error) {
		m.end("engines")
		if err != nil {
			return
		}
		for i := range reply.Engines {
			reply.Engines[i].mark = icons.ParseEngineIcon(reply.Engines[i].Icon)
		}
		m.Engines.Set(slices.DeleteFunc(reply.Engines, func(e EngineRow) bool {
			return e.Enabled != nil && !*e.Enabled || e.Installed != nil && !*e.Installed
		}))
		m.Preferred.Set(reply.Preferred)
		if m.FormEngine.Peek() == "" {
			m.FormEngine.Set(m.defaultEngine())
		}
	})
}

func (m *Model) loadBoards() {
	if !m.begin("boards") {
		m.reload = true
		return
	}
	tasks := taskRepos(m.app)
	go func() {
		var saved, stored ReposReply
		_ = kit.Call(m.app, 25*time.Second, "repos.list", map[string]any{}, &saved)
		_ = kit.Call(m.app, 25*time.Second, "issue.repos", map[string]any{}, &stored)
		repos := mergeRepos(saved.Repos, tasks, stored.Repos)
		boards := make([]Board, len(repos))
		var wg sync.WaitGroup
		for i, repo := range repos {
			wg.Add(1)
			go func() {
				defer wg.Done()
				var board Board
				if err := kit.Call(m.app, 20*time.Second, "issue.list", map[string]any{"repo": repo}, &board); err != nil {
					board = Board{RepoRoot: repo, NextID: 1, ReadError: kit.ErrorText(err)}
				} else if board.RepoRoot == "" {
					board.RepoRoot = repo
				}
				boards[i] = board
			}()
		}
		wg.Wait()
		sortBoards(boards)
		m.app.Post(func() { m.loaded(boards) })
	}()
}

func (m *Model) loaded(boards []Board) {
	m.end("boards")
	m.loadAt = time.Now()
	m.Boards.Set(boards)
	m.BoardsLoaded.Set(true)
	m.Stale.Set(false)
	key := ""
	for _, b := range boards {
		if b.ReadError != "" {
			key += b.RepoRoot + "\x00" + b.ReadError + "\n"
		}
	}
	if key != "" && key != m.lastErr {
		for _, b := range boards {
			if b.ReadError != "" {
				kit.Toast(m.ctx, "error", fill("kanban.readFailedToast", "repo", pathTail(b.RepoRoot, 1), "error", b.ReadError))
			}
		}
	}
	m.lastErr = key
	if m.reload {
		m.reload = false
		m.loadBoards()
	}
}

func (m *Model) shownIndex(boards []Board) int {
	if repo := m.ActiveRepo.Peek(); repo != "" {
		if i := slices.IndexFunc(boards, func(b Board) bool { return b.RepoRoot == repo }); i >= 0 {
			return i
		}
	}
	if repo := selectedRepo(m.app); repo != "" {
		if i := slices.IndexFunc(boards, func(b Board) bool { return repoKey(b.RepoRoot) == repoKey(repo) }); i >= 0 {
			return i
		}
	}
	if len(boards) > 0 {
		return 0
	}
	return -1
}

func (m *Model) ActiveBoard() *Board {
	boards := m.Boards.Peek()
	if i := m.shownIndex(boards); i >= 0 {
		return &boards[i]
	}
	return nil
}

func (m *Model) ReplaceBoard(idx int, b Board) {
	m.Boards.Update(func(old []Board) []Board {
		next := append([]Board(nil), old...)
		if idx >= 0 && idx < len(next) {
			next[idx] = b
		}
		return next
	})
}

func (m *Model) SetActiveRepo(repo string) {
	m.ActiveRepo.Set(repo)
	m.Selected.Set(0)
}

func fill(key string, kv ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}

func i18nP(key string) string { return i18n.Peek(key) }
func i18nT(key string) string { return i18n.T(key) }

func tr(key string) func() string { return func() string { return i18n.T(key) } }

func cloneBoard(b Board) Board {
	next := b
	next.Issues = append([]Issue(nil), b.Issues...)
	return next
}

func cloneBoards(list []Board) []Board {
	out := make([]Board, len(list))
	for i, b := range list {
		out[i] = cloneBoard(b)
	}
	return out
}

func (m *Model) OpenTask(id string) {
	m.app.Page.Set("")
	m.app.Selected.Set(id)
}

func today() string { return time.Now().Format("2006-01-02") }

func capital(text string) string {
	if text == "" {
		return ""
	}
	r, n := utf8.DecodeRuneInString(text)
	return string(unicode.ToUpper(r)) + text[n:]
}
